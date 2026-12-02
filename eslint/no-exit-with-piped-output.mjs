const LISTEN = new Set(["on", "once", "addListener", "prependListener", "prependOnceListener"]);

function listenerEvent(node) {
  if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return null;
  const method = node.callee.property;
  const [event] = node.arguments;
  if (method.type !== "Identifier" || !LISTEN.has(method.name)) return null;
  if (event?.type !== "Literal" || typeof event.value !== "string") return null;
  return { target: node.callee.object, event: event.value };
}

function findVariable(scope, name) {
  for (let current = scope; current; current = current.upper) {
    const variable = current.set.get(name);
    if (variable) return variable;
  }
  return null;
}

const noExitWithPipedOutput = {
  meta: {
    type: "problem",
    messages: {
      exit: 'Node emits "exit" before it has read all of {{name}}\'s piped output, so the captured text can be cut short on a busy machine (#105). Listen for "close" instead: it fires after the process exits and its stdio streams end.',
    },
    schema: [],
  },
  create(context) {
    const readers = new Set();
    const exits = [];
    const variableOf = (node) =>
      node.type === "Identifier" ? findVariable(context.sourceCode.getScope(node), node.name) : null;
    return {
      CallExpression(node) {
        const listener = listenerEvent(node);
        if (!listener) return;
        const { target, event } = listener;
        if (event === "exit") {
          const variable = variableOf(target);
          if (variable) exits.push({ node, variable, name: target.name });
          return;
        }
        if (
          event === "data" &&
          target.type === "MemberExpression" &&
          target.property.type === "Identifier" &&
          ["stdout", "stderr"].includes(target.property.name)
        ) {
          const variable = variableOf(target.object);
          if (variable) readers.add(variable);
        }
      },
      "Program:exit"() {
        for (const { node, variable, name } of exits) {
          if (readers.has(variable)) context.report({ node, messageId: "exit", data: { name } });
        }
      },
    };
  },
};

export default noExitWithPipedOutput;
