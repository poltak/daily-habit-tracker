# UI Logic in React

UI Logic belongs to the component or provider that owns the UI state. Create it
through a React hook when that owner renders, initialize it after commit, and
clean it up when the owner unmounts. Do not create all UI Logic at app startup.
Keep constructors and plugin factories free of external effects because React
may discard a render. Use a state subscription to connect Logic to rendering;
React must not replace the Logic instance's state methods.

Keep the `deps` object passed to the owning hook stable, with a memo or an
existing stable object; a new object creates a new Logic instance. Other
components observe an owned Logic through the observer hook and never initialize
or clean it up. Keep the owner above any boundary that disconnects effects for
long periods, because a Logic cannot restart after cleanup.

A page behind the session gate reads the signed-in user with
`useSignedInUser()`, and passes what a Logic needs, such as the user's ID, in
`deps`. It reads the events of the session's Logic with `useAuthEvents()`.

The owning hook needs the App provider above it. A failed initialization or
cleanup goes to the hook's `onError`, or to the logger when the owner passes
none.
