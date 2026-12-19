# Playground content

Each site has a local `content.js` ES module. Its `export function create(order)` returns the following data (plain text, not HTML). `order` is an immutable `{id:'QB-1042', customer:'Priya', city:'Chennai', amount:500, status:'Delivered', item:'Margherita', restaurant:'Pizza Palace', count:1, version:1}`. City, amount (250/500/750), count and status (Delivered, Cancelled, Refunded) vary.

```js
{
  name: 'Spark Factory',
  title: 'Can one worker slow down everyone?', // short, inviting
  intro: 'One or two sentences for a beginner.',
  chapters: [{title, lesson, everyday, example, code, source: [label, httpsUrl], quiz: [{q, options: ['...','...','...'], answer: 0, why}]}],
  incidents: [{title, story, evidence: ['metric or clue', 'another clue'], q, options: ['...','...','...'], answer: 1, why, fix}],
  labs: [{title, task, hint, code, expected, check: {q, options, answer, why}}],
  game: {title, rules, rounds: [{q, options, answer, why}]},
  simulator: {
    title, goal, controls: [['Label','option 0','option 1'], ['Label','a','b','c']],
    run(indices) { // array of option indices, one per control, initially all zero
      return {headers: ['col1','col2'], rows: [['a', 1],['b',2]], bars: [0.25,1], // optional last cell bar per row in 0..1
        stats: [['Label','short value'],['Label','short value']], steps: [['step name','explanation'],['step name','explanation']],
        ok: true, feedback:'...', code:'...'};
    }
  }
}
```

All answers are zero-based. The shell renders progress, navigation, quizzes, game scoring, incident resolution, lab hints/solutions, live results, inspectable code, and playback of steps. Run labs with Python 3, standard library only. Each lab code block runs independently, without prompts or files. Tests can import `create` directly without a browser.
