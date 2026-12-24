// Run with: node --test ci-mac/ci-mac.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, describe, it, mock } from 'node:test'
import {
  checkNetwork,
  DEFAULTS,
  GitHub,
  inLines,
  isAsking,
  isOurs,
  isPromised,
  labelFor,
  noRoom,
  readProjects,
  softnetArguments,
  totalMB,
  workflowOf
} from './ci-mac.mjs'

afterEach(() => mock.restoreAll())

const repo = 'openwatersio/signalk-ui'
const project = { repo, workflow: 'ios-app.yml', callers: ['native.yml', 'nightly.yml'], minutes: 60, here: true }
const other = { ...project, repo: 'openwatersio/tides', callers: ['ci.yml'], pullRequests: true }
const config = { ...DEFAULTS, projects: [project, other] }
const push = {
  id: 51,
  run_attempt: 2,
  head_branch: 'main',
  head_repository: { full_name: repo },
  event: 'push',
  path: '.github/workflows/native.yml'
}
const pull = {
  ...push,
  head_branch: 'units',
  head_repository: { full_name: other.repo },
  event: 'pull_request',
  path: '.github/workflows/ci.yml',
  actor: { type: 'User' }
}

describe('isOurs', () => {
  it('takes what main runs', () => {
    assert(isOurs(push, project))
    assert(isOurs({ ...push, event: 'schedule', path: '.github/workflows/nightly.yml' }, project))
  })

  it('leaves everything else alone', () => {
    for (const change of [
      { event: 'pull_request', actor: { type: 'User' } },
      { event: 'pull_request_target' },
      { head_branch: 'units' },
      { head_repository: { full_name: 'someone/signalk-ui' } },
      { head_repository: null },
      { path: '.github/workflows/new.yml' }
    ])
      assert.equal(isOurs({ ...push, ...change }, project), false, JSON.stringify(change))
  })

  it("takes the team's pull requests where a project wants them, and nobody else's", () => {
    assert(isOurs(pull, other))
    for (const change of [
      { head_repository: { full_name: 'someone/tides' } },
      { head_repository: null },
      { head_branch: 'dependabot/npm_and_yarn/left-pad-2' },
      { actor: { type: 'Bot' } },
      { actor: undefined },
      { event: 'pull_request_target' }
    ])
      assert.equal(isOurs({ ...pull, ...change }, other), false, JSON.stringify(change))
    assert.equal(isOurs(pull, { ...other, pullRequests: 'false' }), false)
  })
})

describe('readProjects', () => {
  const read = (list, only) => readProjects(JSON.stringify(list), { org: 'openwatersio', base: 'plain', bases: { 27.1: 'older' }, only })
  const plain = { repo, workflow: 'ios-app.yml', callers: ['native.yml'] }

  it('knows every project, and works for those this Mac is meant for', () => {
    const [first, second] = read([plain, { ...plain, repo: other.repo, minutes: 90 }], [other.repo])
    assert.deepEqual([first.here, first.minutes, second.here, second.minutes], [false, 60, true, 90])
    assert(read([plain])[0].here)
  })

  it('leaves a project that needs another Xcode to a Mac that has it', () => {
    const [older, newer] = read([{ ...plain, xcode: '27.1' }, { ...plain, xcode: '27.9' }])
    assert.deepEqual([older.here, older.image, newer.here], [true, 'older', false])
    assert.equal(read([plain])[0].image, 'plain')
  })

  it('refuses a mistake', () => {
    assert.throws(() => read([{ ...plain, repo: 'someone/signalk-ui' }]), /not a repository/)
    for (const callers of [[], 'ci.yml', undefined]) assert.throws(() => read([{ ...plain, callers }]), /callers/)
    assert.throws(() => read([{ ...plain, xcode: 27.1 }]), /quotes/)
    for (const minutes of ['90', 0, 1.5]) assert.throws(() => read([{ ...plain, minutes }]), /minutes/)
    assert.throws(() => read([plain], ['openwatersio/typo']), /not in projects.json/)
  })

  it('accepts the shared list', () => {
    assert(readProjects(readFileSync(new URL('projects.json', import.meta.url), 'utf8'), DEFAULTS).length)
  })
})

describe('what a run needs', () => {
  it('asks for a Mac, in either workflow', () => {
    assert(isAsking([{ name: 'Find a Mac', status: 'in_progress' }]))
    assert(isAsking([{ name: 'Test iOS / Find a Mac', status: 'queued' }]))
    assert(!isAsking([{ name: 'Find a Mac', status: 'completed' }]))
    assert(!isAsking([{ name: 'Check pins', status: 'in_progress' }]))
  })

  it('still needs the Mac it was promised', () => {
    assert(isPromised([{ name: 'Test iOS / iOS app on our Mac / Test', status: 'queued' }]))
    assert(!isPromised([{ name: 'iOS app on our Mac / Test', status: 'in_progress' }]))
    assert(!isPromised([{ name: 'iOS app / Test', status: 'queued' }]))
  })
})

describe('totalMB', () => {
  const top = 'Processes: 700 total\n2026/12/23 14:03:21\n\nPID    MEM\n'

  it('adds up every process', () => {
    assert.equal(totalMB(top + '0      512M\n14*    1G+\n15     2048K-\n16     0B\n'), 1538)
  })

  it('refuses a list it can read only in part', () => {
    assert.throws(() => totalMB('Processes: 700 total'))
    assert.throws(() => totalMB(top))
    for (const size of ['N/A', '.M', '2.3.4M', '5']) assert.throws(() => totalMB(top + `14     1G\n15     ${size}\n`))
  })
})

it('passes on whole lines, and cuts an endless one', () => {
  const lines = []
  const { add, end } = inLines((line) => lines.push(line), 5)
  for (const data of ['on', 'e\ntwo\nthree', 'fourfive', 'six', '\nseven eight\nni', 'ne']) add(data)
  end()
  assert.deepEqual(lines, ['one', 'two', 'three', 'seven', 'nine'])
})

describe('noRoom', () => {
  const settings = { ...DEFAULTS, limitMB: 32_768 }
  const most = 32_768 - DEFAULTS.copyMB - DEFAULTS.spareMB

  it('needs memory and disk', () => {
    assert.equal(noRoom({ usedMB: most, freeGB: 500 }, settings), undefined)
    assert.match(noRoom({ usedMB: most + 1, freeGB: 500 }, settings), /memory/)
    assert.match(noRoom({ usedMB: NaN, freeGB: 500 }, settings), /memory/)
    assert.match(noRoom({ usedMB: 1000, freeGB: 5 }, settings), /disk/)
    assert.match(noRoom({ usedMB: 1000, freeGB: NaN }, settings), /disk/)
  })
})

describe('checkNetwork', () => {
  const home = ['192.168.1.1', '192.168.1.20', '192.168.64.1']
  const answers = async (_, port) => port === 22
  const onlyInternet = (internet) => (internet ? 0 : 1)
  /** A virtual Mac whose attempts end with what `nc` gives, or say nothing. */
  const copy = (nc) => ({
    async exec(command, { onLine }) {
      if (command.startsWith('route')) return onLine('192.168.64.1')
      const code = nc(command.includes('api.github.com'))
      if (code !== undefined) onLine(`nc ended with ${code}`)
      return code === undefined ? 1 : 0
    }
  })
  const isSafe = async (nc, from = answers) => (await checkNetwork(copy(nc), home, from)).safe

  it('is safe when only the internet can be reached', async () => {
    assert.equal(await isSafe(onlyInternet), true)
  })

  it('is not when something here can be, or nothing at all', async () => {
    assert.equal(await isSafe(() => 0), false)
    assert.equal(await isSafe(() => 1), false)
  })

  it('is not when too little answered to prove it', async () => {
    assert.equal(await isSafe(onlyInternet, async () => false), false)
    assert.equal(await isSafe(onlyInternet, async (host) => host === '192.168.64.1'), false)
  })

  it('does not take a broken attempt for a blocked one', async () => {
    await assert.rejects(isSafe((internet) => (internet ? 0 : 127)), /Could not try/)
    await assert.rejects(isSafe((internet) => (internet ? 0 : undefined)), /Could not try/)
  })
})

describe('waiting', () => {
  const inGroup = { id: 3, name: 'ios-ci', allows_public_repositories: true, restricted_to_workflows: true }
  const waiting = (job, tried, { projects = config.projects, broken, letsIn = projects } = {}) => {
    mock.method(globalThis, 'fetch', async (url) => {
      if (broken && url.includes(broken)) return new Response('no', { status: 403 })
      if (url.includes('/runner-groups'))
        return Response.json({ runner_groups: [{ ...inGroup, selected_workflows: letsIn.map(workflowOf) }] })
      if (url.includes('/jobs?')) return Response.json({ jobs: [job] })
      const queued = url.endsWith('=queued')
      if (url.includes(other.repo)) return Response.json({ workflow_runs: queued ? [{ ...pull, id: 45 }] : [] })
      const strangers = { ...push, id: 30, event: 'pull_request', head_repository: { full_name: 'someone/signalk-ui' } }
      return Response.json({ workflow_runs: queued ? [{ ...push, id: 40 }] : [push, strangers] })
    })
    mock.method(console, 'log', () => {})
    return new GitHub({ ...config, projects }, 'token').waiting(new Map(tried))
  }
  const asking = { name: 'Find a Mac', status: 'in_progress' }
  const promised = { name: 'iOS app on our Mac / Test', status: 'queued' }

  it('takes the oldest of all projects first, and one that only asks once', async () => {
    assert.equal((await waiting(asking)).id, 40)
    const next = await waiting(asking, [['ci-mac-40-2', 1]])
    assert.deepEqual([next.id, next.project.repo], [45, other.repo])
    assert.equal(await waiting({ ...asking, status: 'completed' }), undefined)
  })

  it('tries one that was promised a Mac three times', async () => {
    assert.equal((await waiting(promised, [['ci-mac-40-2', 2]])).id, 40)
    assert.equal((await waiting(promised, [['ci-mac-40-2', 3]])).id, 45)
  })

  it('leaves out the projects this Mac is not meant for', async () => {
    assert.equal((await waiting(asking, [], { projects: [{ ...project, here: false }, other] })).id, 45)
  })

  it('goes on when the group does not let one project in', async () => {
    assert.equal((await waiting(promised, [], { letsIn: [other] })).id, 45)
    assert.equal(await waiting(promised, [], { broken: '/runner-groups' }), undefined)
  })

  it('goes on when one project cannot be read', async () => {
    assert.equal((await waiting(asking, [], { broken: repo })).id, 45)
    assert.equal((await waiting(asking, [], { broken: `${repo}/actions/runs/40/` })).id, 45)
  })
})

describe('register', () => {
  const [mine, others] = config.projects.map(workflowOf)
  const right = {
    id: 3,
    name: 'ios-ci',
    visibility: 'selected',
    allows_public_repositories: true,
    restricted_to_workflows: true,
    selected_workflows: [mine]
  }
  const register = async (group, inGroup = [repo]) => {
    mock.restoreAll()
    const sent = []
    mock.method(globalThis, 'fetch', async (url, { method, body }) => {
      if (method === 'POST') sent.push(JSON.parse(body))
      if (method === 'POST') return Response.json({ runner: { id: 9 } })
      if (url.includes('/3/repositories')) return Response.json({ repositories: inGroup.map((full_name) => ({ full_name })) })
      return Response.json({ runner_groups: [group] })
    })
    const refused = await new GitHub(config, 'token').register('ci-mac-51-2', project).then(
      () => undefined,
      (error) => error.message
    )
    return { sent, refused }
  }

  it('uses a group that lets in the workflows we know', async () => {
    for (const change of [{}, { selected_workflows: [others, mine] }]) {
      const { sent, refused } = await register({ ...right, ...change })
      assert.equal(refused, undefined)
      assert.deepEqual([sent[0].runner_group_id, sent[0].labels], [3, ['ci-mac-51-2']])
      assert.match(sent[0].name, /^mac-1-ci-mac-51-2-/)
    }
  })

  it('refuses one that lets in anything else, or not this project', async () => {
    for (const change of [
      { restricted_to_workflows: false, selected_workflows: [] },
      { restricted_to_workflows: false },
      { selected_workflows: undefined },
      { selected_workflows: [mine, `${repo}/.github/workflows/ci.yml@refs/heads/main`] },
      { selected_workflows: [mine.replace('main', 'units')] },
      { selected_workflows: [others] },
      { allows_public_repositories: false },
      { name: 'Default' }
    ]) {
      const { sent, refused } = await register({ ...right, ...change })
      assert.match(refused, /runner group/, JSON.stringify(change))
      assert.equal(sent.length, 0)
    }
    const { sent, refused } = await register(right, [other.repo])
    assert.match(refused, /does not include/)
    assert.equal(sent.length, 0)
  })
})

it('blocks this Mac and every private network', () => {
  const blocked = softnetArguments.find((each) => each.startsWith('--net-softnet-block='))
  for (const place of ['@host', '10.0.0.0/8', '100.64.0.0/10', '172.16.0.0/12', '192.168.0.0/16'])
    assert(blocked.includes(place), place)
})

it('agrees with the guide on names', () => {
  const guide = readFileSync(new URL('README.md', import.meta.url), 'utf8')
  assert(guide.includes('name: Find a Mac\n'))
  assert.match(guide, /name: .* on our Mac\n/)
  assert(guide.includes("format('ci-mac-{0}-{1}', github.run_id, github.run_attempt)"))
  const label = guide.match(/LABEL: (.+)/)[1]
  const filled = label.replace('${{ github.run_id }}', push.id).replace('${{ github.run_attempt }}', push.run_attempt)
  assert.equal(filled, labelFor(push))
})
