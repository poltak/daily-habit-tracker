# UI Logic in React

UI Logic belongs to the component or provider that owns the UI state. Create it
through a React hook when that owner renders, initialize it after commit, and
clean it up when the owner unmounts. Do not create all UI Logic at app startup.
Keep constructors and plugin factories free of external effects because React
may discard a render. Use a state subscription to connect Logic to rendering;
React must not replace the Logic instance's state methods.

The owning hook is `useLogic({ LogicClass, deps })` in
`features/core/logic/use-logic.ts`. It returns `{ logic, state }`, and `state`
is the tracked state of `useLogicState`, below. Pass `deps`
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
  the same keys and the same values, by `Object.is`, are no change. From
  the start of a cleanup until the Logic starts again, it takes no inputs.
- A component never gives inputs to a Logic itself, with a setter or with an
  effect. Only the hook calls `receiveInputs()`. The lint rule
  `architecture/logic-inputs` stops such a call.

Use `initialInputs` in place of `inputs` when the Logic needs only the first
value, such as the first value of a form field. The constructor receives it
as `deps.initialInputs`, and the Logic never sees a later value. A component
cannot give both.

Other components observe an owned Logic and never initialize or clean it up.
`useLogicState(logic)` returns the state in a proxy that records each field
the component reads during render, to any depth, and the component renders
again only when one of those fields changes. No code names a field a second
time: a component that shows `state.user.name` does not render again for
`state.user.email`, and one that reads no field never renders again for a
state change. `useLogic` gives its `state` the same way, and `useGlobalPlugin`
uses it. There is no hook that subscribes to the whole state or to a selected
field. Compute a derived value with a plain function of the state during
render, or keep it in the state.

The record lasts as long as the component, so a read that React Compiler skips
on a later render stays in it. After the commit, a read from a handler, an
effect or a Logic that got part of the state can only add a field of the state
itself, or of an object that render read into. It cannot start the record of an object that render
only passed on, such as a map in the `inputs` of a Logic, so the component
still renders again for a new entry of that map. A handler sees the values of
the last render. In a component that the compiler does not compile, a field
that render does not read can be old there, so a handler that needs such a
field calls a method of the Logic, which reads the field itself. The same object from the hooks of two
components is not `===`, so compare ids, not objects, across components. The
Logic must keep the objects of the state that did not change, as `setState`
does for each field that it does not get.

A provider that shares a Logic with a subtree gives the Logic in the context
value, never its state. A value with the state is a new object on each state
change, so each component that reads the context renders again, whatever
field it reads. In a production app made from this template, one write to a
global cache rendered about 735 components again. With a context value that
stays the same and a subscription for each field, about 100 rendered again.
`ErrorTrackingProvider` and `GlobalLogicProvider` give their Logic, and each
consumer subscribes with `useLogicState`. The lint rule
`stack/context-logic-state` stops a context value that holds the result of
`useLogic`, the `state` from it, a value from `useLogicState`, or a value made
from one of these.

A component reads the state of a Logic only through these hooks, never from
the Logic during render. React Compiler keeps a value that a component computes
during render until one of its inputs is a new object. A Logic stays the same
object while its state changes, so `logic.state.x`, `const { state } = logic`,
or a call such as `logic.visibleItems()` can show an old value. Compute the
value with a plain function of the state that the hook returns, or keep the
value in the state. A handler or an effect can call Logic methods, because it
does not run during render. `stack/logic-render-reads` stops a read during
render. It has no types, so it finds a Logic by the name `logic`, a name that
ends in `Logic`, or a value that `useLogic` or `useLogicState` gives or takes.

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

A hidden `<Activity>` keeps the state of its subtree and runs the cleanup of
its effects, so `useLogic` cleans up the Logic: the `signal` aborts, and the
callbacks of `registerCleanup`, `onCleanup`, and the plugins run. When the
Activity shows again, the hook initializes the same instance again, with the
state that it kept, a new `signal`, and the inputs of that commit. So
`onInitialize` can run more than once, and it must start again what cleanup
stopped. A task that the cleanup interrupted gets back the task fields from
before it started, and its end records nothing. Unmount cleans up for good.
Inside a route that `KeepAliveOutlet` keeps, `useLogic` does not clean up:
it holds the cleanup back until the outlet drops the route, as
[Keep-alive routes](#keep-alive-routes) says.

Only the owner of a Logic calls `initialize()`: `useLogic`, or a test. A
Logic does not call `this.initialize()` on itself, for example to wait in a
method until it is ready. After a cleanup, that call starts a new run, so
`onInitialize` and the start work of the plugins run again. In a project made
from this template, a recorder Logic waited this way in a public method. When
the template added the restart, the recorder started two times and sent each
audio part two times. To wait for the start, use a flag or a promise that
`onInitialize` sets and the cleanup clears. The lint rule
`architecture/logic-self-initialize` reports `this.initialize()` in a class
that extends `Logic`.

Cleanup aborts `this.signal`, and `setState` does nothing until the Logic
starts again. But async code that waits at an `await` runs on when the wait
ends. So after an `await`, check the signal before the code writes outside
the Logic. Keep the signal in a constant before the first `await`: after a
restart, `this.signal` is a new signal that is not aborted, and `setState`
takes calls again, so a check of `this.signal` lets the work of the earlier
run through.

```ts
const signal = this.signal;
await this.deps.notes.ensureNote(this.deps.noteId);
if (signal.aborted) {
  return;
}
this.currentInputs.onLoaded(
  this.deps.notes.state.openedNotes[this.deps.noteId],
);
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
`deps`. It reads the events of the session with
`useGlobalReader("auth").events`.

The owning hook needs the App provider above it. A failed initialization or
cleanup goes to the hook's `onError`, or to the logger when the owner passes
none.

## Global UI state

Some UI state must live as long as the app: the session, and the server data
that a user comes back to. `GlobalLogic` holds it. It is in
`features/core/ui/global-logic.ts`, and `GlobalLogicProvider` in `main.tsx`
owns it, above the router. It has no state of its own. It combines global
plugins, which are LogicPlugin classes in files named `*-global-plugin.ts`.
Each plugin has its own state and its own subscription. The provider gives
`GlobalLogic` the whole `App` as `deps`, so a plugin can use each field that a
project adds to `App`.

### The plugin list

`features/core/ui/global-plugins.ts` lists the global plugins. It is a
composition root, so it may import the plugin of each feature. A new global
plugin needs one line there. `defineGlobalPlugins` does not compile when a
plugin has no `reader`, or when a plugin other than `auth` has no `reset()`.

### Hooks

- `useGlobalPlugin(name)` returns `{ logic, state }` of one plugin. The
  `state` is the tracked state of `useLogicState`, so the component renders
  again only when a field of that plugin that it read changes. Use it
  to read global state in a component and to call the methods that change it.
- `useGlobalReader(name)` returns the reader of a plugin. Use it to build the
  `deps` of a local Logic. It does not make the component render again.
- `useResetGlobalData()` returns a function that forgets the global data. Only
  an error boundary uses it.

### Readers

A reader is a separate frozen object, made with `createReader` in
`features/core/logic/global-reader.ts`. It has the plugin's `state`,
`subscribe`, `events.listen`, and the load and write methods that the plugin
names. A local Logic gets only a reader in `deps`. It can read the state,
listen to events, ask for a load, and call a write method. It cannot reach any
other method of the plugin. A component changes global state through
`useGlobalPlugin`.

A local Logic changes global state only through the write methods of a reader.
A write method changes the state at once, sends the request, corrects the
state when the request fails, and throws the error. The response's change
envelope then gives the state the values of the server, as
[Writes return their changes](ui-server-data.md#writes-return-their-changes) says. A create
waits for the response when the backend gives the ID. A write that a reset
overtook changes no state. The caller runs it in its
own task, so the task state and the error show at the place of the change. The
rules of [optimistic UI](optimistic-ui.md) apply. A Logic test passes
`global.plugins.<name>.reader`.

Lint stops a local Logic and a plugin that is not global from importing a
`*-global-plugin.ts` file. The feature's `types.ts` exports the type of the
reader, such as `NotesReader`.

### Reset

A global plugin that is not `auth` has `reset()`, which returns it to the state
of a new app. `GlobalLogic` calls `reset()` on each such plugin when the
signed-in user changes, so that no data of one user stays for the next.

`resetData()` does the same on demand. Both error boundaries call it in
`beforeReset`, and the boundary of the route outlet calls it also when the user
leaves a failed page. A retry or a later visit then does not render the same bad
cached data again.

### Server data

[Server data in global plugins](ui-server-data.md) has the rules for the
server data that a global plugin holds, and for the data that a local Logic
loads itself.

## Keep-alive routes

`KeepAliveOutlet` in `features/core/ui/keep-alive-outlet.tsx` takes the place
of `Outlet` in the layout of the signed-in pages. It keeps the last 5 routes
that it rendered, each in `<Activity mode="hidden">`, so a page that the user
comes back to shows at once, with its state and its window scroll position.

- The key of a route is its path and its query. A project whose pages keep a
  tab, a search, or an open panel in the query gives `routeKey` the path
  only, so that a change of the query keeps the page and gives it the new
  location. Each kept route renders with its own saved location, so
  `useParams` and `useLocation` give the values of that route.
- The outlet drops the least recently shown route after the limit. A replace
  navigation drops the route that it leaves, because no history entry leads
  back to it. A page that ends its flow, such as a form after a save,
  navigates with `replace`.
- Inside a kept route, `useLogic` cleans up a Logic only when the outlet drops
  the route. The `KeepAliveScopeLogic` of the route holds the cleanup back while the
  route is hidden.
- `useLogic` tells the Logic when the route hides and shows. The Logic reads
  `isActive`, overrides `onActiveChange(active)`, and gives the value to its
  plugins. A poll, such as the wait for a job, calls `await this.whenActive()`
  before each round, and checks the signal after it.
- A hidden route still gets the changes of the global caches through its
  readers, and React renders it again at a low priority. It keeps its holds,
  so the outlet keeps the cache keys of the 5 routes.
- React disconnects the effects of a hidden route. Its listeners, its keyboard
  shortcuts, its document title and its focus do not act. An effect sets the
  document title or the focus again when the route shows.
- `display: none` resets the scroll position of a scroll container inside
  the page, such as a side rail with its own scroll bar. Only the window
  scroll position comes back.
- The DOM of a hidden route stays in the page, hidden with `display: none`. In
  a black box test, find elements by role, because `getByRole` skips hidden
  elements, and `getByLabel` and `getByText` do not.
- Because the DOM of a hidden route stays, two routes can render the same
  record. Do not make an element `id` from record data alone. Make it with
  `useId()`, so that the `form`, `aria-controls` and `htmlFor` of a page never
  find an element of a hidden page.
- A Close or Back action that returns to the page before it goes back in the
  history with `navigate(-1)`. It does not add or replace an entry with the
  same path, because the next Back would then show the same kept page.

## Error boundaries

A rendering error is a defect in a component. Two error boundaries keep it from
blanking the page. One is around the route outlet: it leaves the header usable
and clears on navigation. The other is around the whole app. Add a boundary
around another part of a page only when that part can fail by itself. The
root logs rendering errors. Boundaries report through UI Logic and
resolve them after recovery. Before a retry, each boundary forgets the global
data with `resetData()`, as [Reset](#reset) says.
