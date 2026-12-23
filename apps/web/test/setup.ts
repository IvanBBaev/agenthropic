/**
 * Testing Library's `findBy*` and `waitFor` give up after 1 s by default. On a
 * loaded machine a jsdom render can take longer than that, so a test failed
 * for the load and not for the code. 10 s stays under `testTimeout`
 * (vitest.config.ts), so a real miss still fails with Testing Library's own
 * message, which names what was not found.
 */
import { configure } from '@testing-library/react';

configure({ asyncUtilTimeout: 10_000 });
