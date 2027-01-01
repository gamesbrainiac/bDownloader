import { test } from 'node:test';

test('[cap] Skip option', { skip: true }, () => {});
test('[cap] Todo option', { timeout: 5, todo: 'later' }, () => {});
