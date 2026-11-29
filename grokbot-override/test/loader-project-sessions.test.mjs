import assert from 'node:assert/strict'
import test from 'node:test'

import { bootPlugin, READY, REMOTE, waitFor } from './loader-boot.mjs'

const ROSTER = 'grokbot-override:roster'
const MAIN = 'plugin-workspace:grokbot-override'

test('native workspace shortcuts browse projects and files and start a draft for the exact bot without touching Bot Chat', { skip: !READY && 'dev dependencies not installed' }, async t => {
  const intents = []
  let host
  let allowFiles = true
  const { panes, workspaces, mount, calls, errors } = await bootPlugin(t, {
    ctxExtras: {
      runAction: (...args) => (intents.push(['action', ...args]), { ok: allowFiles })
    },
    tweak: sdk => {
      host = sdk.host
      host.setWorkspaceScope = (...args) => intents.push(['scope', ...args])
      host.revealPane = id => intents.push(['reveal', id])
      host.newChat = (...args) => intents.push(['draft', ...args])
    }
  })
  const roster = mount(panes.find(p => p.id === 'roster').render)
  const projects = await waitFor(() => [...roster.querySelectorAll('button')].find(button => button.textContent.trim() === 'Projects & sessions'), 'Projects & sessions shortcut')
  const files = [...roster.querySelectorAll('button')].find(button => button.textContent.trim() === 'Files')
  assert.ok(files, 'Files shortcut in the Bots sidebar')
  intents.length = 0
  files.click()
  assert.deepEqual(intents, [['action', 'view.showFiles'], ['reveal', 'files']], 'native file browser opens without redirecting to a bot or passing a path')
  allowFiles = false
  intents.length = 0
  files.click()
  assert.deepEqual(intents, [['action', 'view.showFiles']], 'an unavailable action does not fall back to another path')
  assert.ok(calls.some(c => c.method === 'notify' && c.params.title === 'Could not open workspace files'))
  const tabs = document.createElement('div')
  tabs.setAttribute('data-tree-tab', ROSTER)
  document.body.append(tabs)
  await waitFor(() => document.getElementById('grokbot-override-hide-strip'), 'override chrome')

  intents.length = 0
  projects.click()
  assert.deepEqual(intents, [['scope', 'sessions'], ['reveal', 'sessions']])
  assert.equal(document.getElementById('grokbot-override-hide-strip'), null, 'keeps native navigation visible')
  panes.find(p => p.id === 'palette-back').data.run()
  assert.ok(document.getElementById('grokbot-override-hide-strip'), 'return restores the override chrome')

  const botRow = await waitFor(() => [...roster.querySelectorAll('button.gbo-row')].find(button => button.textContent.includes('Scholar')), 'remote bot')
  botRow.click()
  const chat = mount((await waitFor(() => workspaces.get('grokbot-override'), 'Bot Chat workspace')).render)
  await waitFor(() => chat.textContent.includes('hello scholar'), 'Bot Chat transcript')
  const mutationCount = () => calls.filter(c => ['session.create', 'session.title', 'prompt.submit', 'openSession'].includes(c.method)).length
  const before = mutationCount()
  const newSession = async () => {
    chat.querySelector('button[aria-label="Sessions"]').click()
    ;(await waitFor(() => [...chat.querySelectorAll('[role="menuitem"]')].find(item => item.textContent.trim() === 'New session'), 'New session menu item')).click()
    await waitFor(() => !chat.querySelector('[role="menu"]'), 'closed Sessions menu')
  }
  intents.length = 0
  await newSession()
  assert.deepEqual(intents, [['scope', 'sessions'], ['reveal', 'sessions'], ['draft', REMOTE.route], ['reveal', 'workspace']])
  assert.equal(mutationCount(), before, 'browsing and creating a draft make no transcript writes')

  intents.length = 0
  panes.find(p => p.id === 'palette-back').data.run()
  assert.deepEqual(intents, [['reveal', ROSTER], ['reveal', MAIN]])
  assert.ok(chat.textContent.includes('hello scholar'), 'same Bot Chat is still there')

  intents.length = 0
  delete host.newChat
  await newSession()
  assert.deepEqual(intents, [], 'unsupported hosts do not change the workspace or fall back to another profile')
  assert.ok(calls.some(c => c.method === 'notify' && c.params.title === 'Could not start a new session'))
  assert.deepEqual(errors, [])
})
