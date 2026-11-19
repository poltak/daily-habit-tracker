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
each render. Give it through `initialInputs` or through a named Logic method.
The API client gives a new object each time you read a route, such as
`app.api.me`, so pass `app.api`.
In development, the hook logs a warning when one hook call creates its Logic
10 times in a row, less than a second apart. The `changedDeps` field of the
warning names the value that changed. Move that value out of `deps`.

A Logic can need a value of the render at construction, such as the first
value of a form field from a prop, when a change of that value must not create
a new instance. Give such values in `initialInputs`, not in `deps`:

```tsx
const { logic } = useLogic({
  LogicClass: ProfileFormLogic,
  deps: { services: app.services, userId },
  initialInputs: { name },
});
```

- The constructor receives `{ ...deps, initialInputs }`. Each instance gets the
  `deps` and the `initialInputs` of the render that creates it.
- A changed `initialInputs` value does not create a new instance.
- Send a later change of such a value to the Logic through a named method, in
  an effect after commit.

Other components observe an owned Logic and never initialize or clean it up.
`useLogicInstance(logic)` returns the whole state, so the component renders
again on each state change of that Logic. When a component needs only one
field of a Logic that other components change, use
`useLogicValue(logic, select)`. It renders again only when the selected value
changes. `select` must return a value that the state holds already, such as
`(state) => state.name`. A new object or array on each call breaks the snapshot
rule of React's `useSyncExternalStore`.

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

Keep the owner above any boundary that disconnects effects for long periods,
because a Logic cannot restart after cleanup.

A page behind the session gate reads the signed-in user with
`useSignedInUser()`, and passes what a Logic needs, such as the user's ID, in
`deps`. It reads the events of the session's Logic with `useAuthEvents()`.

The owning hook needs the App provider above it. A failed initialization or
cleanup goes to the hook's `onError`, or to the logger when the owner passes
none.
