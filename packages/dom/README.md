# @intentlayer/dom

Scoped DOM adapter connecting `@intentlayer/core` to native web controls. React is not required.

```ts
import { createGuard } from '@intentlayer/dom';

const guard = createGuard({
  root: container,
  lookbackMs: 300,
  onCommit: (actionId) => performOperation(actionId)
});
```

See the repository root [README.md](../../README.md) for the integration checklist and limitations.
