import { describe, it } from 'node:test'
import { KINDS, runScenario, type Scenario } from '../helpers/live-page'

// A board: each column lists the cards of one status, and each card lists
// its people. The card is a component in a list row, and the people it is
// given are an array that is made anew every time the prop is read. So the
// list of people reads, on every run, an object that no store field holds,
// and subscribes anew. When its row was told of a change it subscribed to
// the row while the row was telling its observers, and was told again
// without end: the page stopped answering.

interface Issue {
  id: number
  title: string
  status: string
  userIds: string[]
}

const issue = (id: number, status: string, userIds: string[]): Issue => ({ id, title: `t${id}`, status, userIds })
const state = () => ({
  users: [
    { id: 'u1', name: 'A' },
    { id: 'u2', name: 'B' },
  ],
  issues: [issue(1, 'todo', ['u1', 'u2']), issue(2, 'todo', ['u2']), issue(3, 'done', ['u1'])],
})

const helpers = `
function people(issue, users) { return issue.userIds.map((id) => users.find((u) => u.id === id)).filter(Boolean) }
function of(issues, status) { return issues.filter((i) => i.status === status) }
const columns = [{ id: 'todo' }, { id: 'done' }]
class Column extends Component {
  template({ status, issues = [] }) {
    const users = store.users
    return (
      <div class="col">
        <h4>{status} {issues.length}</h4>
        <div>{issues.map((issue) => <Card key={issue.id} issueId={issue.id} title={issue.title} people={people(issue, users)} />)}</div>
      </div>
    )
  }
}`

// The method reads the props of the card: they are a field the card follows.
const card = (row: string) => `
class Card extends Component {
  picked = 0
  pick() { this.picked = this.props.issueId }
  template({ issueId, title, people = [] }) {
    return <div class="card" click={() => this.pick()}><p>{title}</p><div>{people.map((u) => ${row})}</div></div>
  }
}`

const jsx = `<div>{columns.map((c) => <Column key={c.id} status={c.id} issues={of(store.issues, c.id)} />)}</div>`

type Card = [title: string, ...people: string[]]

function board(wrap: (name: string) => string, todo: Card[], done: Card[]): string {
  const one = ([title, ...names]: Card) =>
    `<span><div class="card"><p>${title}</p><div>${names.map(wrap).join('')}</div></div></span>`
  const column = (status: string, cards: Card[]) =>
    `<span><div class="col"><h4>${status} ${cards.length}</h4><div>${cards.map(one).join('')}</div></div></span>`
  return `<div>${column('todo', todo)}${column('done', done)}</div>`
}

function scenario(name: string, row: string, wrap: (name: string) => string, pre = ''): Scenario {
  const shows = (todo: Card[], done: Card[]) => board(wrap, todo, done)
  return {
    name,
    state,
    pre: `${helpers}${pre}${card(row)}`,
    jsx,
    first: shows(
      [
        ['t1', 'A', 'B'],
        ['t2', 'B'],
      ],
      [['t3', 'A']],
    ),
    steps: [
      [
        (s) => (s.store.issues[0].title = 'new'),
        shows(
          [
            ['new', 'A', 'B'],
            ['t2', 'B'],
          ],
          [['t3', 'A']],
        ),
      ],
      [
        (s) => Object.assign(s.store.issues[0], { status: 'done' }),
        shows(
          [['t2', 'B']],
          [
            ['new', 'A', 'B'],
            ['t3', 'A'],
          ],
        ),
      ],
      [
        (s) => (s.store.issues[0].userIds = ['u2']),
        shows(
          [['t2', 'B']],
          [
            ['new', 'B'],
            ['t3', 'A'],
          ],
        ),
      ],
      [
        (s) => (s.store.users[1].name = 'B2'),
        shows(
          [['t2', 'B2']],
          [
            ['new', 'B2'],
            ['t3', 'A'],
          ],
        ),
      ],
      [
        (s) => Object.assign(s.store.issues[0], { status: 'todo', title: 'back' }),
        shows(
          [
            ['back', 'B2'],
            ['t2', 'B2'],
          ],
          [['t3', 'A']],
        ),
      ],
      [
        (s) => s.store.issues[1].userIds.push('u1'),
        shows(
          [
            ['back', 'B2'],
            ['t2', 'B2', 'A'],
          ],
          [['t3', 'A']],
        ),
      ],
      [(s) => s.store.issues.splice(0, 1), shows([['t2', 'B2', 'A']], [['t3', 'A']])],
    ],
  }
}

const scenarios: Scenario[] = [
  scenario(
    'a card in a list row, given people that are made on each read',
    `<b key={u.id}>{u.name}</b>`,
    (name) => `<b>${name}</b>`,
  ),
  scenario(
    'the same, with a component for each of the people',
    `<Tag key={u.id} name={u.name} />`,
    (name) => `<span><b>${name}</b></span>`,
    `
class Tag extends Component { template({ name }) { return <b>{name}</b> } }`,
  ),
]

for (const kind of KINDS) {
  describe(`a list over a prop that is made on each read, with ${kind}`, () => {
    for (const one of scenarios) it(one.name, { timeout: 20_000 }, () => runScenario(one, kind))
  })
}
