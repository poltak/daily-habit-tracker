# UI Logic in React

UI Logic belongs to the component or provider that owns the UI state. Create it
through a React hook when that owner renders, initialize it after commit, and
clean it up when the owner unmounts. Do not create all UI Logic at app startup.
Keep constructors and plugin factories free of external effects because React
may discard a render. Use a state subscription to connect Logic to rendering;
React must not replace the Logic instance's state methods.

The owning hook is `useLogic({ LogicClass, deps })` in
`features/core/logic/use-logic.ts`. It returns `{ logic, state }`. Keep the
`deps` object stable, with a memo or an existing stable object; a new object
creates a new Logic instance. A new `LogicClass` also creates a new instance.

A Logic can need a value of the render at construction, such as the first
value of a form field from a prop, when a change of that value must not create
a new instance. Give such values in `initialInputs`, not in `deps`:

```tsx
const deps = useMemo(() => ({ services, userId }), [services, userId]);
const { logic } = useLogic({
  LogicClass: ProfileFormLogic,
  deps,
  initialInputs: { name },
});
```

- The constructor receives `{ ...deps, initialInputs }`. Each instance gets the
  `initialInputs` of the render that creates it.
- A changed `initialInputs` value does not create a new instance. Only a new
  `LogicClass` or a new `deps` object does.
- Send a later change of such a value to the Logic through a named method, in
  an effect after commit.
- Do not put such a value in the `deps` memo and leave it out of the memo's
  dependency list. React Compiler does not compile a component that does this.

Other components observe an owned Logic and never initialize or clean it up.
`useLogicInstance(logic)` returns the whole state, so the component renders
again on each state change of that Logic. When a component needs only one
field of a Logic that other components change, use
`useLogicValue(logic, select)`. It renders again only when the selected value
changes. `select` must return a value that the state holds already, such as
`(state) => state.name`. A new object or array on each call breaks the snapshot
rule of React's `useSyncExternalStore`.

Keep the owner above any boundary that disconnects effects for long periods,
because a Logic cannot restart after cleanup.

A page behind the session gate reads the signed-in user with
`useSignedInUser()`, and passes what a Logic needs, such as the user's ID, in
`deps`. It reads the events of the session's Logic with `useAuthEvents()`.

The owning hook needs the App provider above it. A failed initialization or
cleanup goes to the hook's `onError`, or to the logger when the owner passes
none.
