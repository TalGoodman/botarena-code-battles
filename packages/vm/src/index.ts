export * from './host.js';
// Wave 1: the real sandboxed interpreter replaces the host.ts stub. The
// explicit re-export shadows the star-exported stub createVM (host.ts is a
// frozen contract file — extend only, never edit).
export { createVM, BUILTIN_ARITY } from './vm.js';
