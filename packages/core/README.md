# @intentlayer/core

Pure TypeScript decision engine for IntentLayer with an injectable monotonic clock and zero browser imports.

```ts
import { createDecisionEngine } from '@intentlayer/core';

const engine = createDecisionEngine({
  now: () => performance.now(),
  lookbackMs: 300
});
```

See the repository root [README.md](../../README.md) for the state model, sequence diagram, and limitations.
