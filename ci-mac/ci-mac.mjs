// Runs our projects' jobs on a Mac of ours, each in its own copy of a virtual Mac. See README.md beside this.
import { execFile, execFileSync, spawn } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { createConnection, createServer } from 'node:net'
import { homedir, networkInterfaces, totalmem } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)

const HOME = join(homedir(), '.config/ci-mac')
const LOGS = join(homedir(), 'Library/Logs/ci-mac')
const SERVICE = 'io.openwaters.ci-mac'
/** The shared list of projects. `install` copies it along with this program. */
const PROJECTS = join(dirname(fileURLToPath(import.meta.url)), 'projects.json')
const PLIST = join(homedir(), 'Library/LaunchAgents', `${SERVICE}.plist`)
/** Every copy's name starts with this, so leftovers can be found and deleted. */
const COPY = 'ci-mac-job-'

export const DEFAULTS = {
  org: 'openwatersio',
  /** The repositories this Mac works for, or nothing for every one in projects.json. */
  only: undefined,
  /** The runner group that lets in each project's workflow on main and nothing else. */
  group: 'ios-ci',
  /** Tells apart Macs that share the work. */
  name: 'mac-1',
  tart: 'tart',
  tartHome: join(homedir(), '.tart'),
  base: 'ci-mac-base',
  /** The virtual Macs for projects that ask for one version of Xcode, such as { '27.1': 'ci-mac-27.1' }. */
  bases: {},
  /** The folder softnet is in. Tart looks for it on the PATH. */
  softnet: '/usr/local/libexec/ci-mac',
  /** The most memory everything on this Mac may use, together, before the virtual Mac is stopped. */
  limitMB: Math.round(totalmem() / 1024 ** 2),
  /** What a virtual Mac takes, and what must stay free beyond that for everything else to grow into. */
  copyMB: 8_700,
  spareMB: 1_000,
  diskGB: 40,
  /** The least disk that may be left while a virtual Mac runs, before it is stopped. */
  leastGB: 10
}

const log = (...words) => console.log(new Date().toISOString(), ...words)

/**
 * Whether a run is one we test here: main's own commit, tested because it was pushed, on a schedule, or by hand, and in
 * a project that wants it, a pull request from a branch here, in a run that a person started. A fork can call its
 * branch main too, so the branch alone says nothing. Dependabot's branches bring in packages that nobody has looked at.
 * The project's workflow file checks this again, and also who opened the pull request.
 */
export function isOurs(each, project) {
  if (each.head_repository?.full_name !== project.repo) return false
  if (!project.callers.some((file) => each.path === `.github/workflows/${file}`)) return false
  if (each.event === 'pull_request')
    return project.pullRequests === true && each.actor?.type === 'User' && !each.head_branch.startsWith('dependabot/')
  return each.head_branch === 'main' && ['push', 'schedule', 'workflow_dispatch'].includes(each.event)
}

/** What the runner group calls a project's workflow. */
export const workflowOf = ({ repo, workflow }) => `${repo}/.github/workflows/${workflow}@refs/heads/main`

/**
 * What a run can want a Mac for. `asks` is the job that waits to hear from one, and `runs` the job that then goes to
 * it. Must match the workflows.
 */
export const WORK = {
  upload: { asks: /Find a Mac to upload$/, runs: /Upload on our Mac/, suffix: '-upload' },
  test: { asks: /Find a Mac$/, runs: /(?<!Upload) on our Mac/, suffix: '' }
}

/** The name a run waits for, and the label its job asks for. */
export const labelFor = (each, work = 'test') => `ci-mac-${each.id}-${each.run_attempt}${WORK[work].suffix}`

/** Whether a run is still waiting to hear from a Mac. */
export const isAsking = (jobs, work = 'test') =>
  jobs.some((job) => WORK[work].asks.test(job.name) && ['queued', 'in_progress'].includes(job.status))

/** Whether a run was promised a Mac, and its job has none. It waits a day for one, so it can't be left. */
export const isPromised = (jobs, work = 'test') =>
  jobs.some((job) => WORK[work].runs.test(job.name) && job.status === 'queued')

/** Adds up `top -stats pid,mem`, whose sizes look like 812K, 1024M+ or 2G. */
export function totalMB(top) {
  const lines = top.split('\n')
  const heading = lines.findIndex((line) => /^PID\s+MEM\s*$/.test(line))
  const processes = lines.slice(heading + 1).filter((line) => line.trim())
  if (heading < 0 || !processes.length) throw new Error('Could not read how much memory is in use.')
  let total = 0
  for (const line of processes) {
    const found = line.match(/^\s*\d+\*?\s+(\d+(?:\.\d+)?)([BKMG])[+-]?\s*$/)
    if (!found) throw new Error(`Could not read how much memory is in use: ${line}`)
    total += Number(found[1]) * { B: 1 / 1048576, K: 1 / 1024, M: 1, G: 1024 }[found[2]]
  }
  return Math.round(total)
}

/** Why a virtual Mac can't start now, or nothing if it can. */
export function noRoom({ usedMB, freeGB }, config) {
  const most = config.limitMB - config.copyMB - config.spareMB
  if (!(usedMB <= most)) return `${usedMB} MB of memory is in use, and the most is ${most} MB`
  if (!(freeGB >= config.diskGB)) return `${freeGB} GB of disk is free, and it needs ${config.diskGB} GB`
}

/**
 * What softnet blocks: this Mac and every private network, except for looking up names. It never passes on IPv6, so
 * that needs no rule.
 */
export const softnetArguments = [
  '--net-softnet',
  '--net-softnet-block=@host,10.0.0.0/8,100.64.0.0/10,169.254.0.0/16,172.16.0.0/12,192.168.0.0/16',
  '--net-softnet-allow=out proto udp @host port 53,out proto tcp @host port 53'
]

function readConfig() {
  const file = join(HOME, 'config.json')
  const config = { ...DEFAULTS, ...(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}) }
  const taken = [config.base, ...Object.values(config.bases)].find((each) => each.startsWith(COPY))
  if (taken) throw new Error(`The base can't be called ${taken}: those are deleted.`)
  config.projects = readProjects(readFileSync(PROJECTS, 'utf8'), config)
  return config
}

/** The projects in the shared list, whose mistakes would otherwise only show as jobs that nobody takes. */
export function readProjects(text, { org, only, base, bases }) {
  const all = JSON.parse(text)
  for (const each of all) {
    if (!each.repo?.startsWith(`${org}/`)) throw new Error(`${each.repo} is not a repository of ${org}.`)
    if (!each.workflow || !Array.isArray(each.callers) || !each.callers.length)
      throw new Error(`${each.repo} needs a workflow and a list of callers.`)
    if (each.xcode !== undefined && typeof each.xcode !== 'string') throw new Error(`${each.repo} needs its xcode in quotes.`)
    if (each.minutes !== undefined && !(Number.isInteger(each.minutes) && each.minutes > 0))
      throw new Error(`${each.repo} needs a whole number of minutes.`)
    if (![undefined, true, false].includes(each.pullRequests))
      throw new Error(`${each.repo} needs true or false for pullRequests, without quotes.`)
  }
  const unknown = only?.find((repo) => !all.some((each) => each.repo === repo))
  if (unknown) throw new Error(`${unknown} is not in projects.json.`)
  // The others stay known, because the runner group lets them in as well.
  return all.map((each) => {
    // A project that asks for an Xcode this Mac doesn't have is left to the others, because its tests would only fail.
    const image = each.xcode ? bases[each.xcode] : base
    return { minutes: 60, ...each, image, here: Boolean(image) && (!only || only.includes(each.repo)) }
  })
}

const usedMB = async () =>
  totalMB((await run('/usr/bin/top', ['-l', '1', '-stats', 'pid,mem'], { timeout: 20_000 })).stdout)

async function measure(config) {
  const [used, { stdout: disk }] = await Promise.all([usedMB(), run('/bin/df', ['-g', config.tartHome], { timeout: 20_000 })])
  return { usedMB: used, freeGB: Number(disk.trim().split('\n').at(-1).split(/\s+/)[3]) }
}

/** Why a running virtual Mac has to stop, or nothing if it can go on. */
export function tooMuch({ usedMB, freeGB }, config) {
  if (!(usedMB <= config.limitMB)) return `${usedMB} MB of memory is in use`
  if (!(freeGB >= config.leastGB)) return `Only ${freeGB} GB of disk is free`
}

/** Passes on whole lines as they come, cut to a length, so that a job can't fill this Mac's memory with an endless one. */
export function inLines(onLine, longest = 10_000) {
  let rest = ''
  return {
    add(data) {
      const lines = (rest + data).split('\n')
      rest = lines.pop().slice(0, longest)
      for (const line of lines) onLine(line.slice(0, longest))
    },
    end() {
      if (rest) onLine(rest)
    }
  }
}

/** The copy that is running, so that stopping this program stops it too. */
let current

/** One virtual Mac, from its copy being made to its being deleted. */
class Copy {
  constructor(config, label, base = config.base) {
    this.base = base
    this.config = config
    this.name = COPY + label
    this.env = { ...process.env, TART_HOME: config.tartHome, PATH: `${config.softnet}:${process.env.PATH}` }
  }

  /** Has a time limit, because a job can make anything that runs inside the virtual Mac hang. */
  tart(...args) {
    const timeout = args[0] === 'clone' ? 10 * 60_000 : 30_000
    return run(this.config.tart, args, { env: this.env, timeout, killSignal: 'SIGKILL' })
  }

  async start({ open = false } = {}) {
    current = this
    await this.tart('clone', this.base, this.name)
    const args = ['run', '--no-graphics', '--no-audio', '--no-clipboard', ...(open ? [] : softnetArguments), this.name]
    this.process = spawn(this.config.tart, args, { env: this.env, stdio: ['ignore', 'pipe', 'pipe'] })
    let said = ''
    for (const stream of [this.process.stdout, this.process.stderr]) stream.on('data', (data) => (said += data))
    this.ended = new Promise((done) => {
      this.process.on('error', (error) => done(`tart did not start: ${error.message}`))
      this.process.on('exit', (code) => done(`the virtual Mac ended (${code}). ${said.trim()}`))
    })
    this.watch().catch((error) => log(`Could not stop ${this.name}: ${error.message}`))
    const until = Date.now() + 120_000
    while (Date.now() < until) {
      const ended = await Promise.race([this.ended, sleep(1000)])
      if (ended) throw new Error(ended)
      try {
        await this.tart('exec', this.name, 'true')
        return
      } catch {
        // Not up yet.
      }
    }
    throw new Error('The virtual Mac did not start within 2 minutes.')
  }

  /** Stops the virtual Mac before other work on this Mac runs out of memory or disk. */
  async watch() {
    this.peakMB = 0
    let failed = 0
    while (!this.gone) {
      await sleep(3000)
      if (this.gone) return
      try {
        const now = await measure(this.config)
        failed = 0
        this.peakMB = Math.max(this.peakMB, now.usedMB)
        const reason = tooMuch(now, this.config)
        if (!reason || this.gone) continue
        log(`${reason}. Stopping ${this.name}.`)
      } catch (error) {
        if (++failed < 5 || this.gone) continue
        log(`Stopping ${this.name}, because nothing is watching the memory and disk. ${error.message}`)
      }
      // Lets the runner tell GitHub, which otherwise waits a long time for it.
      const told = this.tart('exec', this.name, 'pkill', '-INT', '-f', 'Runner.Listener').then(() => sleep(5000))
      await Promise.race([told.catch(() => {}), sleep(8000)])
      return this.delete()
    }
  }

  /** Runs a command in the virtual Mac, and passes on each line it prints. Only a job may take longer than a minute. */
  exec(command, { input = '', onLine = () => {}, timeout = 60_000 } = {}) {
    return new Promise((done, failed) => {
      const args = ['exec', '-i', this.name, 'bash', '-lc', command]
      const options = { env: this.env, stdio: ['pipe', 'pipe', 'pipe'], timeout, killSignal: 'SIGKILL' }
      const child = spawn(this.config.tart, args, options)
      const { add, end } = inLines(onLine)
      for (const stream of [child.stdout, child.stderr]) stream.on('data', add)
      child.stdin.on('error', () => {})
      child.stdin.end(input)
      child.on('error', failed)
      child.on('close', (code) => {
        end()
        // It has no code when a signal ended it.
        done(code ?? 1)
      })
    })
  }

  async delete() {
    this.gone = true
    await this.tart('stop', '--timeout', '5', this.name).catch(() => {})
    this.process?.kill('SIGKILL')
    for (let tries = 0; ; tries++) {
      try {
        const { stdout } = await this.tart('list', '--quiet', '--source', 'local')
        if (!stdout.split('\n').includes(this.name)) return
        await this.tart('delete', this.name)
      } catch (error) {
        if (tries === 10) throw error
        await sleep(1000)
      }
    }
  }
}

/** Whether something answers at an address, tried from this Mac. */
function answers(host, port) {
  return new Promise((done) => {
    const socket = createConnection({ host, port, timeout: 2000 })
    const finish = (yes) => {
      socket.destroy()
      done(yes)
    }
    socket
      .on('connect', () => finish(true))
      .on('error', () => finish(false))
      .on('timeout', () => finish(false))
  })
}

/** This Mac's own addresses, and its router's. */
function homeAddresses() {
  const route = execFileSync('/sbin/route', ['-n', 'get', 'default'], { encoding: 'utf8' })
  const own = Object.values(networkInterfaces()).flat()
  return [
    route.match(/gateway: (\S+)/)?.[1],
    ...own.filter((each) => !each.internal && !each.address.startsWith('fe80')).map((each) => each.address)
  ]
}

/**
 * Tries this Mac and the home network from inside a virtual Mac. It only counts places that answer this Mac, because one
 * where nothing listens looks blocked either way.
 */
export async function checkNetwork(copy, addresses = homeAddresses(), answersHere = answers) {
  let gateway = ''
  await copy.exec("route -n get default | awk '/gateway/ {print $2}'", { onLine: (line) => (gateway ||= line.trim()) })
  const known = [...new Set([gateway, ...addresses].filter(Boolean))]
  const tried = known.flatMap((host) => [22, 80, 443, 445, 5900].map((port) => ({ host, port })))
  const answered = await Promise.all(tried.map(({ host, port }) => answersHere(host, port)))
  const places = tried.filter((_, index) => answered[index])

  const reach = async (host, port) => {
    let answer
    // It says how it went itself, because tart's own failures look the same as a refused connection.
    const command = `nc -z -G 3 -w 3 ${host} ${port}; echo "nc ended with $?"`
    await copy.exec(command, { onLine: (line) => (answer = line.match(/^nc ended with ([01])$/)?.[1] ?? answer) })
    if (!answer) throw new Error(`Could not try ${host}:${port} from the virtual Mac.`)
    return answer === '0'
  }
  const results = await Promise.all(
    places.map(async ({ host, port }) => ({ place: `${host}:${port}`, reached: await reach(host, port) }))
  )
  // Tried the same way, so that a virtual Mac that can't reach anything doesn't pass for one that is blocked.
  const internet = await reach('api.github.com', 443)
  // The virtual Mac's own way out, and somewhere else.
  const enough = places.some(({ host }) => host === gateway) && places.some(({ host }) => host !== gateway)
  return { results, internet, enough, safe: enough && internet && results.every(({ reached }) => !reached) }
}

function report({ results, internet, enough, safe }) {
  for (const { place, reached } of results) log(reached ? 'REACHED' : 'blocked', place)
  log(internet ? 'internet works' : 'NO INTERNET')
  if (!enough) log('Too few places on this Mac and its network answered for this to prove anything.')
  log(safe ? 'The network block works.' : 'The network block does NOT work.')
}

export class GitHub {
  constructor(config, token) {
    this.config = config
    this.token = token
    this.seen = new Map()
    this.complaints = new Map()
  }

  async call(method, path, body) {
    const seen = method === 'GET' ? this.seen.get(path) : undefined
    const response = await fetch(`https://api.github.com/${path}`, {
      method,
      signal: AbortSignal.timeout(20_000),
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${this.token}`,
        'user-agent': 'ci-mac',
        // An answer that has not changed does not count against the token's hourly limit.
        ...(seen && { 'if-none-match': seen.etag })
      },
      body: body && JSON.stringify(body)
    })
    if (response.status === 304) return seen.answer
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${(await response.text()).slice(0, 200)}`)
    const answer = response.status === 204 ? undefined : await response.json()
    if (method === 'GET') {
      if (this.seen.size > 500) this.seen.clear()
      this.seen.set(path, { etag: response.headers.get('etag'), answer })
    }
    return answer
  }

  async jobs(each) {
    const path = `repos/${each.project.repo}/actions/runs/${each.id}/attempts/${each.run_attempt}/jobs?per_page=100`
    return (await this.call('GET', path)).jobs
  }

  /** A project's runs that may need a Mac. */
  async runs(project) {
    const branch = project.pullRequests ? '' : 'branch=main&'
    const path = `repos/${project.repo}/actions/runs?${branch}per_page=100&status=`
    const pages = [await this.call('GET', `${path}in_progress`), await this.call('GET', `${path}queued`)]
    const runs = pages.flatMap((page) => page.workflow_runs).filter((each) => isOurs(each, project))
    // One can change from queued to in progress between the two requests.
    return [...new Map(runs.map((each) => [each.id, { ...each, project }])).values()]
  }

  /** What needs a Mac, in any project: uploads first, then the oldest. `tries` counts how often this one has tried each. */
  async waiting(tries) {
    const found = []
    for (const project of this.config.projects.filter((each) => each.here))
      // One that can't be read must not keep the others waiting.
      found.push(...(await this.needs(project, tries).catch((error) => this.complain(project, error))))
    return found.sort((a, b) => (b.work === 'upload') - (a.work === 'upload') || a.each.id - b.each.id)
  }

  /** What needs a Mac in one project. */
  async needs(project, tries) {
    const found = []
    let failed = false
    for (const each of await this.runs(project)) {
      const jobs = await this.jobs(each).catch((error) => {
        failed = true
        return this.complain(project, error)
      })
      for (const work of Object.keys(WORK)) {
        const label = labelFor(each, work)
        const tried = tries.get(label) ?? 0
        if (tried < 3 && (isPromised(jobs, work) || (isAsking(jobs, work) && !tried))) found.push({ each, work, label })
      }
    }
    if (!found.length) return found
    // Here, so that a group that isn't right yet costs the run no try, and doesn't hold up other projects.
    await this.group(project)
    // So that the same mistake is said again if it comes back.
    if (!failed) this.complaints.delete(project.repo)
    return found
  }

  /** Says what is wrong with a project once, not every 15 seconds. */
  complain({ repo }, { message }) {
    if (this.complaints.get(repo) !== message) log(`Can't work for ${repo}: ${message}`)
    this.complaints.set(repo, message)
    return []
  }

  /**
   * The group's number, if it is set up right. The group is what keeps strangers' code away, so don't rely on nobody ever
   * having changed it. One that leaves this project out would keep the job waiting for a day.
   */
  async group({ repo, ...project }) {
    const name = this.config.group
    const groups = `orgs/${this.config.org}/actions/runner-groups`
    const { runner_groups: all } = await this.call('GET', `${groups}?per_page=100`)
    const group = all.find((each) => each.name === name)
    if (!group) throw new Error(`There is no runner group called ${name}.`)
    const allowed = this.config.projects.map(workflowOf)
    const strange = group.selected_workflows?.find((each) => !allowed.includes(each))
    if (!group.restricted_to_workflows || strange)
      throw new Error(`The runner group ${name} lets in ${strange ?? 'every workflow'}. See projects.json.`)
    const mine = workflowOf({ repo, ...project })
    if (!group.selected_workflows?.includes(mine)) throw new Error(`The runner group ${name} does not let in ${mine}.`)
    if (!group.allows_public_repositories) throw new Error(`The runner group ${name} does not allow public repositories.`)
    if (group.visibility === 'selected') {
      const { repositories } = await this.call('GET', `${groups}/${group.id}/repositories?per_page=100`)
      if (!repositories.some((each) => each.full_name === repo))
        throw new Error(`The runner group ${name} does not include ${repo}.`)
    }
    return group.id
  }

  /** Registers a runner that takes one job with this label, and gives what it needs to start. */
  async register(label, project) {
    const id = await this.group(project)
    // A name of its own for each try, because one that a crash left behind keeps its name for a while.
    const name = `${this.config.name}-${label}-${Date.now().toString(36)}`
    const body = { name, runner_group_id: id, labels: [label] }
    return this.call('POST', `orgs/${this.config.org}/actions/runners/generate-jitconfig`, body)
  }

  async unregister(id) {
    await this.call('DELETE', `orgs/${this.config.org}/actions/runners/${id}`).catch((error) => {
      if (!error.message.includes(': 404')) log(error.message)
    })
  }

  /** Always a success, because one left pending would hold up a pull request if this program went away. */
  say({ each }, context, description) {
    const status = { state: 'success', context, description }
    return this.call('POST', `repos/${each.project.repo}/statuses/${each.head_sha}`, status)
  }

  /** Tells the waiting run that its Mac is ready. find.sh waits for this. */
  ready(one) {
    return this.say(one, one.label, 'One of our Macs is ready')
  }

  /** Tells it that this Mac has to finish something first, or has no room yet. */
  inLine(one) {
    return this.say(one, `${one.label}-line`, 'In line for one of our Macs')
  }
}

/** Tells runs that they are in line, again and again, so that they notice when this Mac goes away. */
export class Line {
  constructor(github) {
    this.github = github
    this.told = new Map()
  }

  /** `waiting` is what still needs a Mac, and `taken` the label of what this Mac is doing. */
  async update(waiting, taken, now = Date.now()) {
    for (const one of waiting) {
      if (one.label === taken || now - (this.told.get(one.label) ?? 0) < 3 * 60_000) continue
      // One project that can't be told must not keep the others from hearing.
      await this.github.inLine(one).catch((error) => this.github.complain(one.each.project, error))
      this.told.set(one.label, now)
    }
  }
}

async function takeJob(config, github, one) {
  const { each, work, label } = one
  const copy = new Copy(config, label, each.project.image)
  // The workflow has its own limit, so this only ends a job that got past it.
  const longest = (each.project.minutes + 5) * 60_000
  let runner
  try {
    await copy.start()
    copy.leave = () => runner && github.unregister(runner.id)
    const network = await checkNetwork(copy)
    if (!network.safe) {
      report(network)
      throw new Error('Not starting a runner without the network block.')
    }
    const registered = await github.register(label, each.project)
    runner = registered.runner

    let said = Promise.resolve()
    let started = false
    let isReady = false
    let lines = 0
    /** Ends when the run no longer needs this Mac, or its job has taken longer than it is allowed to. */
    async function unwanted() {
      const until = Date.now() + 10 * 60_000
      // Twice in a row, because its job only appears a moment after the run has stopped asking.
      for (let without = 0; without < 2 && Date.now() < until && !copy.gone;) {
        await sleep(30_000)
        if (started) return sleep(longest, 'took too long', { ref: false })
        const jobs = await github.jobs(each).catch((error) => log(error.message))
        if (!jobs) continue
        const here = jobs.some((job) => job.runner_name === runner.name && job.status === 'in_progress')
        without = here || isAsking(jobs, work) || isPromised(jobs, work) ? 0 : without + 1
      }
      return started ? sleep(longest, 'took too long', { ref: false }) : 'got no job'
    }
    const finished = copy.exec(
      'read -r ACTIONS_RUNNER_INPUT_JITCONFIG; export ACTIONS_RUNNER_INPUT_JITCONFIG; cd ~/actions-runner && ./run.sh',
      {
        input: `${registered.encoded_jit_config}\n`,
        timeout: longest + 15 * 60_000,
        onLine(line) {
          // The runner says about 20 things. A job could say anything here, and must not fill the disk.
          if (++lines <= 200) log(`[${label}]`, line.slice(0, 500))
          if (!isReady && line.includes('Listening for Jobs')) {
            isReady = true
            said = github.ready(one).catch((error) => log(error.message))
          }
          if (line.includes('Running job')) started = true
        }
      }
    )
    const outcome = await Promise.race([finished, copy.ended, unwanted()])
    await said
    log(`${label} ended (${outcome}). Memory in use peaked at ${copy.peakMB} MB.`)
    await saveDiagnostics(copy, label)
  } finally {
    if (runner) await github.unregister(runner.id)
    await copy.delete()
  }
}

/** GitHub keeps no logs of the runner itself, and the copy is about to go. */
async function saveDiagnostics(copy, label) {
  if (copy.gone) return
  try {
    const { stdout } = await copy.tart(
      'exec',
      copy.name,
      'bash',
      '-c',
      'cd ~/actions-runner/_diag && tail -n 2000 Runner_*.log | head -c 500000'
    )
    mkdirSync(LOGS, { recursive: true })
    writeFileSync(join(LOGS, `${label}.log`), stdout)
    const old = readdirSync(LOGS)
      .filter((file) => file.startsWith('ci-mac-'))
      .map((file) => join(LOGS, file))
      .sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs)
      .slice(0, -20)
    for (const file of old) rmSync(file)
  } catch (error) {
    log(`Could not save the runner's log: ${error.message}`)
  }
}

/**
 * Keeps to one virtual Mac at a time. Only one program can listen on a port, and macOS frees it however that program
 * ends, so nothing is left behind to clear up.
 */
function lock() {
  return new Promise((done, failed) => {
    const server = createServer()
    server.on('error', () => failed(new Error('ci-mac is already running.')))
    server.listen({ host: '127.0.0.1', port: 47_913, exclusive: true }, done)
  })
}

/** Deletes what a restart or a crash left behind. */
async function cleanUp(config) {
  const leftovers = new Copy(config, '')
  const { stdout } = await leftovers.tart('list', '--quiet', '--source', 'local')
  for (const name of stdout.split('\n').filter((each) => each.startsWith(COPY))) {
    log(`Deleting ${name}, left from before.`)
    const copy = new Copy(config, name.slice(COPY.length))
    await copy.delete()
  }
}

async function serve(config) {
  await lock()
  const github = new GitHub(config, readFileSync(join(HOME, 'token'), 'utf8').trim())
  log(`Waiting for jobs from ${config.projects.filter((each) => each.here).map((each) => each.repo).join(', ')}.`)
  const line = new Line(github)
  const tries = new Map()
  /** The label of what this Mac is doing, and whether it is still busy with it. */
  let taken
  let busy = false
  let clean = false
  let last
  for (;;) {
    try {
      // Also after each job, in case its copy could not be deleted. After a restart, the disk may still be on its way.
      if (!clean && !busy) await cleanUp(config)
      if (!busy) clean = true
      const waiting = existsSync(join(HOME, 'paused')) ? [] : await github.waiting(tries)
      const next = busy ? undefined : waiting[0]
      if (next) {
        const reason = noRoom(await measure(config), config)
        if (reason && last !== next.label + 'busy') log(`Leaving ${next.label} for now: ${reason}.`)
        if (reason) last = next.label + 'busy'
        else {
          tries.set(next.label, (tries.get(next.label) ?? 0) + 1)
          log(`Taking ${next.label} from ${next.each.project.repo}.`)
          clean = false
          busy = true
          taken = next.label
          // Not waited for, so that what comes in meanwhile hears that it is in line.
          takeJob(config, github, next)
            .catch(async (error) => {
              log(error.message)
              taken = undefined
              // The run may be one that has to be tried again, and starting a virtual Mac over and over helps nobody.
              await sleep(5 * 60_000)
            })
            .finally(() => {
              busy = false
              taken = undefined
            })
        }
      }
      await line.update(waiting, taken)
    } catch (error) {
      if (error.message !== last) log(error.message)
      last = error.message
    }
    // While it is busy, nothing here is waiting for a quick answer, and the token has an hourly limit.
    await sleep(busy ? 60_000 : 15_000)
  }
}

/**
 * Puts the source into the virtual Mac in pieces, because Tart 2.43 drops the connection while it sends a lot:
 * https://github.com/openai/tart/issues/1492. Once that is fixed, one `tar xf -` can do this.
 */
async function send(copy, source) {
  const size = 1024 * 1024
  const pieces = Array.from({ length: Math.ceil(source.length / size) }, (_, n) => String(n).padStart(5, '0'))
  await copy.exec('mkdir -p ~/src ~/pieces')
  for (const [n, name] of pieces.entries()) {
    const input = source.subarray(n * size, (n + 1) * size)
    const receive = `cat > ~/pieces/${name} && [ $(stat -f %z ~/pieces/${name}) = ${input.length} ]`
    for (let tries = 1; await copy.exec(receive, { input }); tries++)
      if (tries === 5 || copy.gone) throw new Error('Could not copy the source into the virtual Mac.')
  }
  const failed = await copy.exec('cat ~/pieces/* | tar xf - -C ~/src && rm -r ~/pieces', { onLine: (line) => log(line) })
  if (failed) throw new Error('Could not unpack the source in the virtual Mac.')
}

/** Runs one command in a fresh copy, with the folder it is run from, and GitHub not involved. */
async function tryOut(config, folder, script, open) {
  const reason = noRoom(await measure(config), config)
  if (reason) throw new Error(`No room: ${reason}.`)
  const copy = new Copy(config, 'try')
  const began = Date.now()
  try {
    await copy.start({ open })
    log(`Started in ${Math.round((Date.now() - began) / 1000)} seconds.`)
    const source = execFileSync('git', ['-C', folder, 'archive', 'HEAD'], { maxBuffer: 1024 ** 3 })
    await send(copy, source)
    const code = await copy.exec(`cd ~/src\n${readFileSync(script, 'utf8')}`, {
      onLine: (line) => console.log(line),
      timeout: 0
    })
    log(
      `Ended with ${code} after ${Math.round((Date.now() - began) / 1000)} seconds. Memory peaked at ${copy.peakMB} MB.`
    )
    process.exitCode = code || (copy.gone ? 1 : 0)
  } finally {
    await copy.delete()
  }
}

async function check(config, open) {
  const reason = noRoom(await measure(config), config)
  if (reason) throw new Error(`No room: ${reason}.`)
  const copy = new Copy(config, 'check')
  try {
    await copy.start({ open })
    const network = await checkNetwork(copy)
    report(network)
    process.exitCode = network.safe ? 0 : 1
  } finally {
    await copy.delete()
  }
}

/** Starts this program now and whenever you log in, from its own copy, so that changes to a checkout don't reach it. */
async function install(config) {
  // Starting again would end a job that is running.
  const { stdout } = await new Copy(config, '').tart('list', '--source', 'local', '--format', 'json')
  if (JSON.parse(stdout).some((each) => each.Name.startsWith(COPY) && each.Running))
    throw new Error(`A job is running. Create ${join(HOME, 'paused')}, and try again when it has ended.`)
  const program = join(homedir(), '.local/share/ci-mac/ci-mac.mjs')
  mkdirSync(join(program, '..'), { recursive: true })
  mkdirSync(LOGS, { recursive: true })
  if (fileURLToPath(import.meta.url) !== program) {
    copyFileSync(fileURLToPath(import.meta.url), program)
    copyFileSync(PROJECTS, join(dirname(program), 'projects.json'))
  }
  const strings = [process.execPath, program, 'serve'].map((each) => `<string>${each}</string>`).join('')
  writeFileSync(
    PLIST,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${SERVICE}</string>
<key>ProgramArguments</key><array>${strings}</array>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ExitTimeOut</key><integer>60</integer>
<key>StandardOutPath</key><string>${LOGS}/service.log</string>
<key>StandardErrorPath</key><string>${LOGS}/service.log</string>
</dict></plist>
`
  )
  stop()
  // An older one can take up to a minute to stop, and until then this fails.
  for (let tries = 1; ; tries++) {
    try {
      execFileSync('/bin/launchctl', ['bootstrap', `gui/${process.getuid()}`, PLIST], { stdio: 'pipe' })
      break
    } catch (error) {
      if (tries === 35) throw error
      await sleep(2000)
    }
  }
  log(`Running. It writes to ${LOGS}/service.log.`)
}

function stop() {
  try {
    execFileSync('/bin/launchctl', ['bootout', `gui/${process.getuid()}/${SERVICE}`], { stdio: 'ignore' })
  } catch {
    // It was not running.
  }
}

function uninstall() {
  stop()
  rmSync(PLIST, { force: true })
}

async function main([command, ...rest]) {
  // Works whatever is wrong with the settings.
  if (command === 'uninstall') return uninstall()
  const config = readConfig()
  const open = rest.includes('--without-network-block')
  const args = rest.filter((each) => !each.startsWith('--'))
  if (command === 'serve') return serve(config)
  if (command === 'install') return install(config)
  if (command === 'room') {
    const now = await measure(config)
    return console.log(JSON.stringify(now), noRoom(now, config) ?? 'There is room.')
  }
  if (!['check', 'try'].includes(command))
    throw new Error('Use install, uninstall, serve, check, room, or try <folder> <script>.')
  await lock()
  await cleanUp(config)
  if (command === 'check') return check(config, open)
  return tryOut(config, resolve(args[0]), resolve(args[1]), open)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, async () => {
      await current?.delete().catch(() => {})
      await current?.leave?.()
      process.exit(1)
    })
  main(process.argv.slice(2)).then(
    () => process.exit(),
    (error) => {
      log(error.message)
      process.exit(1)
    }
  )
}
