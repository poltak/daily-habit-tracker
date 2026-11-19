// React Compiler keeps a value that a component computes during render until
// one of its inputs is a new object. A Logic stays the same object while its
// state changes, so a read of `logic.state` or a call of a Logic method during
// render can show an old value. The rule has no types, so it finds a Logic by
// its name and by the hooks that return it.
import { describeFile } from "./paths.ts";
import type {
  AstNode,
  CallExpression,
  MemberExpression,
  Node,
  Rule,
  VariableDeclarator,
} from "./plugin-types.ts";

interface FunctionNode extends Node {
  id?: { name?: string } | null;
}

const functionTypes = new Set([
  "ArrowFunctionExpression",
  "FunctionExpression",
  "FunctionDeclaration",
]);

// A callback of these array methods runs while the component renders.
const renderCallbacks = new Set([
  "every",
  "filter",
  "find",
  "findIndex",
  "findLast",
  "findLastIndex",
  "flatMap",
  "forEach",
  "map",
  "reduce",
  "some",
  "sort",
  "toSorted",
]);

const logicName = /^(?:logic|[a-z]\w*Logic)$/;

const enclosingFunction = (node: Node): FunctionNode | undefined => {
  let current = node.parent;
  while (current && !functionTypes.has(current.type)) {
    current = current.parent;
  }
  return current;
};

const isRenderCallback = (fn: FunctionNode) => {
  const call = fn.parent as AstNode | undefined;
  return (
    call?.type === "CallExpression" &&
    call.arguments?.includes(fn as AstNode) === true &&
    call.callee?.type === "MemberExpression" &&
    renderCallbacks.has(call.callee.property?.name ?? "")
  );
};

// A component or a hook, named as React names them. `memo(...)` and
// `forwardRef(...)` take the component as their argument.
const nameOf = (fn: FunctionNode): string | undefined => {
  if (fn.id?.name) {
    return fn.id.name;
  }
  let holder = fn.parent;
  if (holder?.type === "CallExpression") {
    holder = holder.parent;
  }
  return holder?.type === "VariableDeclarator"
    ? (holder as VariableDeclarator).id.name
    : undefined;
};

const runsInRender = (node: Node) => {
  let fn = enclosingFunction(node);
  while (fn && isRenderCallback(fn)) {
    fn = enclosingFunction(fn);
  }
  const name = fn && nameOf(fn);
  return !!name && /^(?:[A-Z]|use[A-Z0-9])/.test(name);
};

export const logicRenderReads: Rule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "A component reads the state of a Logic through a hook, never from the Logic during render.",
    },
    schema: [],
    messages: {
      state:
        "Do not read `{{name}}.state` during render. React Compiler keeps the first value while the Logic object stays the same. Use the state from useLogic, useLogicInstance, or useLogicValue. See docs/agents/ui-logic.md.",
      call: "Do not call `{{name}}.{{method}}()` during render. React Compiler keeps the first result while the Logic object stays the same. Compute the value from the state that a hook returns, or keep it in the state. See docs/agents/ui-logic.md.",
    },
  },
  create(context) {
    const file = describeFile(context.filename ?? context.getFilename());
    if (!file || file.isTest || !file.workspace.endsWith("/frontend")) {
      return {};
    }

    // Names that hold a Logic although their name does not say so:
    // `const { logic: notes } = useLogic(...)` and `useLogicInstance(notes)`.
    const logics = new Set<string>();
    const candidates: { node: Node; name: string; method?: string }[] = [];
    const isLogic = (name: string) => logicName.test(name) || logics.has(name);

    return {
      VariableDeclarator(node: VariableDeclarator) {
        const init = node.init;
        if (
          init?.type === "CallExpression" &&
          init.callee?.name === "useLogic" &&
          node.id.type === "ObjectPattern"
        ) {
          for (const member of node.id.properties ?? []) {
            if (member.key?.name === "logic" && member.value?.name) {
              logics.add(member.value.name);
            }
          }
        }
        // `const { state } = logic` reads the state as `logic.state` does.
        if (init?.type === "Identifier" && node.id.type === "ObjectPattern") {
          for (const member of node.id.properties ?? []) {
            if (member.key?.name === "state") {
              candidates.push({ node: member, name: init.name ?? "" });
            }
          }
        }
      },
      CallExpression(node: CallExpression) {
        const argument = node.arguments[0];
        if (
          ["useLogicInstance", "useLogicValue"].includes(
            node.callee.name ?? "",
          ) &&
          argument?.type === "Identifier" &&
          argument.name
        ) {
          logics.add(argument.name);
        }
      },
      MemberExpression(node: MemberExpression) {
        const name = node.object.type === "Identifier" ? node.object.name : "";
        const property = node.computed ? undefined : node.property.name;
        if (!name || !property) {
          return;
        }
        const parent = node.parent as AstNode | undefined;
        if (property === "state") {
          candidates.push({ node, name });
        } else if (
          parent?.type === "CallExpression" &&
          parent.callee === (node as AstNode)
        ) {
          candidates.push({ node, name, method: property });
        }
      },
      "Program:exit"() {
        for (const { node, name, method } of candidates) {
          if (isLogic(name) && runsInRender(node)) {
            context.report({
              node,
              messageId: method ? "call" : "state",
              data: { name, method },
            });
          }
        }
      },
    };
  },
};
