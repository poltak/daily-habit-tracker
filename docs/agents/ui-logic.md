# UI Logic in React

UI Logic belongs to the component or provider that owns the UI state. Create it
through a React hook when that owner renders, initialize it after commit, and
clean it up when the owner unmounts. Do not create all UI Logic at app startup.
Keep constructors and plugin factories free of external effects because React
may discard a render. Use a state subscription to connect Logic to rendering;
React must not replace the Logic instance's state methods.

The owning hook is `useLogic({ LogicClass, deps })` in
`features/core/logic/use-logic.ts`. It returns `{ logic, state }`. Pass `deps`
as a plain object literal. The hook compares `deps` with the `deps` of the
instance by value:

- Plain objects are the same when they have the same keys and each value is
  the same. The order of the keys has no effect.
- Arrays are the same when they have the same length and each element is the
  same.
- Each other value, such as a Service, a function, or a `Date`, must be the
  same value.

A changed value or a new `LogicClass` creates a new Logic instance. The hook
then cleans up the old one. Product code does not use `useMemo`, and
`stack/no-component-state` stops it. React Compiler memoizes the components,
and a component that breaks the rules of React fails the build. The error
names the rule.

A new plain object or array with the same entries keeps the instance. Do not
put a function or a class instance that is new on each render in `deps`,
because the hook compares it by identity, and it creates a new instance on
each render. Give it in `inputs`, or in `initialInputs` when the Logic needs
only the first value. The lint rule `stack/logic-deps` stops a function, a
`new` value, a call, or a JSX element in the `deps` of `useLogic`. A call
that gives a string, a number, or a boolean, such as `String(id)`, is
permitted.
The API client gives a new object each time you read a route, such as
`app.api.me`, so pass `app.api`.
In development, the hook logs a warning when one hook call creates its Logic
10 times in a row, less than a second apart. The `changedDeps` field of the
warning names the value that changed. Move that value out of `deps`.

Give values of the render that change, such as props and callbacks, in
`inputs`. A change of `inputs` never creates a new instance:

```tsx
const { logic } = useLogic({
  LogicClass: ProfileFormLogic,
  deps: { services: app.services, userId },
  inputs: { name, onSaved },
});
```

- The constructor receives the first `inputs` as `deps.initialInputs`.
- After each commit, before the browser paints, the hook gives the current
  `inputs` to the Logic's `receiveInputs()`. The Logic reads them as
  `this.currentInputs`.
- When the inputs changed, `receiveInputs()` calls the Logic's
  `onInputsChange(previous)`. Override it to react to a change. Inputs with
  the same keys and the same values, by `Object.is`, are no change. After
  cleanup starts, the Logic takes no inputs.
- A component never gives inputs to a Logic itself, with a setter or with an
  effect. Only the hook calls `receiveInputs()`. The lint rule
  `architecture/logic-inputs` stops such a call.

Use `initialInputs` in place of `inputs` when the Logic needs only the first
value, such as the first value of a form field. The constructor receives it
as `deps.initialInputs`, and the Logic never sees a later value. A component
cannot give both.

Other components observe an owned Logic and never initialize or clean it up.
`useLogicInstance(logic)` returns the whole state, so the component renders
again on each state change of that Logic. When a component needs only one
field of a Logic that other components change, use
`useLogicValue(logic, select)`. It renders again only when the selected value
changes. `select` must return a value that the state holds already, such as
`(state) => state.name`. A new object or array on each call breaks the snapshot
rule of React's `useSyncExternalStore`.

A provider that shares a Logic with a subtree gives the Logic in the context
value, never its state. A value with the state is a new object on each state
change, so each component that reads the context renders again, whatever
field it reads. In a production app made from this template, one write to a
global cache rendered about 735 components again. With a context value that
stays the same and a subscription for each field, about 100 rendered again.
`ErrorTrackingProvider` and `AuthProvider` give their Logic, and each
consumer subscribes with `useLogicValue` or `useLogicInstance`. The lint rule
`stack/context-logic-state` stops a context value that holds the result of
`useLogic`, the `state` from it, a value from `useLogicInstance` or
`useLogicValue`, or a value made from one of these.

A component reads the state of a Logic only through these hooks, never from
the Logic during render. React Compiler keeps a value that a component computes
during render until one of its inputs is a new object. A Logic stays the same
object while its state changes, so `logic.state.x`, `const { state } = logic`,
or a call such as `logic.visibleItems()` can show an old value. Compute the
value with a plain function of the state that the hook returns, or keep the
value in the state. A handler or an effect can call Logic methods, because it
does not run during render. `stack/logic-render-reads` stops a read during
render. It has no types, so it finds a Logic by the name `logic`, a name that
ends in `Logic`, or a value that `useLogic`, `useLogicInstance`, or
`useLogicValue` gives or takes.

An effect is the last choice in a component. Before you keep one, try these,
in this order:

1. Compute a value from props or state during render.
2. Reply to a user action or to a state change in the Logic method that
   handles it.
3. Reset on an input change in `onInputsChange`, or give the component a
   `key`.
4. Load data in the Logic: `onInitialize`, `executeTask`, or
   `onInputsChange`.
5. Start or stop a Logic with `onInitialize`, `registerCleanup`, or
   `onCleanup`.
6. Move a callback that a ref keeps up to date into the Logic.

An effect that stays keeps something outside React in step, such as a DOM
node, a listener, a timer, an observer, the router, or a resource that
unmount releases. Put a line comment directly above it that names that thing
and the reason, with at least three words after `Effect:`:

```tsx
// Effect: a resize observer paints the bars again when the SVG gets a new width.
useEffect(() => { … }, []);
```

The lint rule `stack/effect-reason` stops an effect without this comment. Its
message gives the list above.

A handler in a component or a hook stays short, such as
`() => logic.save(id)`. Handler logic goes in a method of the Logic, where the
Logic tests reach it: an `await`, a `try`, a loop, more than one `if` or
`switch`, or more than three statements. The JSX calls `logic.method(args)`,
and the method gets the values that it needs as arguments or from
`this.currentInputs`. The lint rule `stack/render-handler-logic` reports such
a handler. It is a warning, because the count is only a rough measure of
logic. `pnpm run lint` runs with `--deny-warnings`, so CI still stops a
handler that it reports. When a handler must stay, such as in a
presentational part that has no Logic, give it a disable comment with the
reason.

Keep the owner above any boundary that disconnects effects for long periods,
because a Logic cannot restart after cleanup.

Cleanup aborts `this.signal`, and `setState` does nothing after that. But
async code that waits at an `await` runs on when the wait ends. So after an
`await`, check the signal before the code writes outside the Logic:

```ts
const response = await this.deps.api.notes.$get(undefined, {
  init: { signal: this.signal },
});
const { notes } = await response.json();
if (this.signal.aborted) {
  return;
}
this.currentInputs.onLoaded(notes);
```

A write outside the Logic is a call on `this.deps`, a call of an input
callback from `this.currentInputs`, `this.events.emit()` or
`emitDetached()`, or a navigation through `location`, `history`, or
`window.open()`. In a production app made from this template, the Logic of a
result card that had unmounted kept loading a quoted post. Its check for the
missing post read its own state, which no longer changed, so each load wrote
to the global cache and started the next load, about 21 times a second. The
code had moved out of an effect with an `isCancelled` flag, and the move lost
the cancellation.

The lint rule `architecture/logic-signal` reports such a call in a class that
extends `Logic` when an `await` or a `.then()` comes before it and no
`.aborted` check or `throwIfAborted()` call comes between. A call that takes
`this.signal` is permitted, and so is `setState`. A branch of an `if` that
does not run after the `await` does not count. The rule is a warning, because
some writes must happen also after cleanup: for example, when the server
deleted a note, its local draft must go. Give such a call a disable comment
with the reason. `pnpm run lint` denies warnings, so each report needs a
check or a comment.

A page behind the session gate reads the signed-in user with
`useSignedInUser()`, and passes what a Logic needs, such as the user's ID, in
`deps`. It reads the events of the session's Logic with `useAuthEvents()`.

The owning hook needs the App provider above it. A failed initialization or
cleanup goes to the hook's `onError`, or to the logger when the owner passes
none.
