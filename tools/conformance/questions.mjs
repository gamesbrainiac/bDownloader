// Every word that is sent to Jev as a question, the model, and the limit a score must be above.
// A change to MODEL, CONTEXT or QUESTIONS changes the report's keys, so every pair is judged again.

export const LIMIT = 0.5;

// An exact version: answers from an alias can change with no change here.
export const MODEL = 'jev-1.14.0';

// The state that all questions of a request share.
export const CONTEXT = {
  about: 'Each question is about one step of a Gherkin test and the Blood function that the test runs for that step.',
  blood: 'Blood is a statically typed programming language. A `?` after a call passes its failure to the caller, which fails the test.',
  matchers: '`haemo.equal(label, got, want)` fails unless got == want. `haemo.is_true(label, got)` fails unless got is true. The label is only for the message. `w` is the test world, which steps share.',
  call: 'The test runs `call`. It shows which values from the step reach the function, and how they are converted.',
  uses: '`uses` has the documentation and signature of the functions of the program under test that `code` and `helpers` call.',
  ranges: 'Text such as int(0, 90) in a step stands for any value in that range. The function gets that value as a parameter.',
};

// One Noul per kind of step. `step`, `argument`, `call`, `code` and `helpers` are fields of the
// question's own instructions, and so is `uses`.
export const QUESTIONS = {
  given: {
    question: 'Does `code`, with its `helpers`, set up the situation that `step` describes?',
    criteria: {
      true: 'Running the function puts the program or the test world into the state that the step states, with its values.',
      false: 'The function does nothing, or sets up a different state or different values.',
    },
  },
  when: {
    question: 'Does `code`, with its `helpers`, do the action that `step` describes?',
    criteria: {
      true: 'Running the function performs the action that the step states, with its values.',
      false: 'The function does nothing, or performs a different action or uses different values.',
    },
  },
  then: {
    question: 'Does `code`, with its `helpers`, check what `step` says, and fail if it is not so?',
    criteria: {
      true: 'The function fails whenever what the step says is not true.',
      false: 'The function never fails, or checks something other than what the step says.',
    },
  },
};

export function questionFor(pair) {
  const { question, criteria } = QUESTIONS[pair.keyword];
  return {
    type: 'noul',
    instructions: {
      question,
      step: pair.step,
      ...(pair.argument === undefined ? {} : { argument: pair.argument }),
      call: pair.call,
      code: pair.source,
      ...(pair.helpers.length ? { helpers: pair.helpers.map((h) => h.source) } : {}),
      ...(pair.uses.length ? { uses: pair.uses } : {}),
    },
    criteria,
  };
}
