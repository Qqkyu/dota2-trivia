const SLEEPS = new Set(["delay", "sleep", "pause", "waitForTimeout"]);
const LOOPS = new Set(["WhileStatement", "DoWhileStatement", "ForStatement", "ForOfStatement", "ForInStatement"]);
const FUNCTIONS = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

function sleepName(node) {
  if (node.type === "CallExpression") {
    const callee = node.callee.type === "MemberExpression" ? node.callee.property : node.callee;
    return callee.type === "Identifier" && SLEEPS.has(callee.name) ? callee.name : null;
  }
  if (node.type === "NewExpression" && node.callee.name === "Promise") {
    const [executor] = node.arguments;
    const body = executor && FUNCTIONS.has(executor.type) ? executor.body : null;
    const call = body?.type === "CallExpression" ? body : body?.body?.[0]?.expression;
    return call?.type === "CallExpression" && call.callee.name === "setTimeout" ? "setTimeout" : null;
  }
  return null;
}

function insidePollingLoop(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (LOOPS.has(current.type)) return true;
    if (FUNCTIONS.has(current.type)) return false;
  }
  return false;
}

const noFixedSleep = {
  meta: {
    type: "problem",
    messages: {
      fixed:
        "A fixed {{name}} races the app and flakes on a busy machine (3751c2f, bcf3dd4, 87c308c). Wait for the condition instead: page.waitFor(expression, timeout). To check that something stays true, poll it in a loop for the whole window.",
    },
    schema: [],
  },
  create(context) {
    return {
      AwaitExpression(node) {
        const name = sleepName(node.argument);
        if (name && !insidePollingLoop(node)) context.report({ node, messageId: "fixed", data: { name } });
      },
    };
  },
};

export default noFixedSleep;
