/**
 * The size of one push, read by both ends.
 *
 * The body cap is what keeps an unauthenticated-shaped mistake from costing CPU;
 * the change cap is what keeps a first sync of a huge library from arriving as
 * one enormous statement batch. A large library pages: `takeBatch` in
 * lib/library-sync.ts cuts each push to fit both. They live in their own file so
 * the browser can import them without pulling in the route.
 */
export const MAX_SYNC_BYTES = 256 * 1024
export const MAX_CHANGES = 500
