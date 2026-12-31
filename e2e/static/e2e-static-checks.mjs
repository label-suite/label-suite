// Static checks over the e2e package (spec e2e-testing; design D7). Each check
// is a pure function over relative paths (and file contents where needed), so
// the test can feed it samples as well as the real tree.
//
// Patterns are written so that their own source text does not match them:
// this file lives in e2e/ and is scanned by findHostsAndPorts like any other.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import ts from "typescript";

/** The one file allowed to hold host names, ports and their defaults (T8). */
export const CONFIG_FILE = "playwright.config.ts";

/** Directories that are tool output or installed packages, not package source. */
const SKIPPED_DIRS = new Set([
  "node_modules",
  "playwright-report",
  "test-results",
  "blob-report",
  "replay-output",
]);

const HOST_AND_PORT_PATTERNS = [/\blocal(?:host)\b/i, /\b127\.0\.0\.1\b/, /:\d{4,5}\b/];

const FIXED_WAIT_PATTERNS = [/\bwaitForTimeout\s*\(/, /\bsetTimeout\s*\(/, /\bsleep\s*\(/];

const SPEC_SUFFIX = ".spec.ts";
const FIXTURES_DIR = "shared/fixtures/";
const SPEC_LOCATION = /^(?!shared\/)[^/]+\/[^/]+\.spec\.ts$/;

/**
 * Lists every file of the e2e package as a POSIX path relative to `root`,
 * skipping installed packages and Playwright output.
 *
 * @param {string} root Absolute path of the e2e package.
 * @returns {string[]} Sorted relative paths.
 */
export function listE2eFiles(root) {
  /** @type {string[]} */
  const found = [];
  /** @param {string} dir */
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) {
          walk(path.join(dir, entry.name));
        }
      } else if (entry.isFile()) {
        found.push(path.relative(root, path.join(dir, entry.name)).split(path.sep).join("/"));
      }
    }
  };
  walk(root);
  return found.sort();
}

/**
 * Reads the given files.
 *
 * @param {string} root Absolute path of the e2e package.
 * @param {string[]} files Paths relative to `root`.
 * @returns {{ path: string, content: string }[]}
 */
export function readE2eFiles(root, files) {
  return files.map((file) => ({
    path: file,
    content: readFileSync(path.join(root, file), "utf8"),
  }));
}

/**
 * @param {{ path: string, content: string }[]} files
 * @param {RegExp[]} patterns
 * @returns {{ path: string, line: number, text: string }[]}
 */
function findLines(files, patterns) {
  /** @type {{ path: string, line: number, text: string }[]} */
  const hits = [];
  for (const file of files) {
    file.content.split("\n").forEach((text, index) => {
      if (patterns.some((pattern) => pattern.test(text))) {
        hits.push({ path: file.path, line: index + 1, text: text.trim() });
      }
    });
  }
  return hits;
}

/**
 * Finds host names, loopback addresses and port numbers anywhere but the
 * config file (spec "spec 不含主機與埠").
 *
 * @param {{ path: string, content: string }[]} files
 * @returns {{ path: string, line: number, text: string }[]}
 */
export function findHostsAndPorts(files) {
  return findLines(
    files.filter((file) => file.path !== CONFIG_FILE),
    HOST_AND_PORT_PATTERNS,
  );
}

/**
 * Finds fixed-time waits in spec files and shared helpers (spec "spec 不使用固定時間等待").
 *
 * @param {{ path: string, content: string }[]} files
 * @returns {{ path: string, line: number, text: string }[]}
 */
export function findFixedWaits(files) {
  return findLines(
    files.filter((file) => file.path.endsWith(SPEC_SUFFIX) || file.path.startsWith("shared/")),
    FIXED_WAIT_PATTERNS,
  );
}

/**
 * Finds files under shared/fixtures/ that are not TypeScript source (spec
 * "共用 fixtures 目錄沒有資料檔"; Hard Rule 6).
 *
 * @param {string[]} files Relative paths.
 * @returns {string[]}
 */
export function findFixtureDataFiles(files) {
  return files.filter((file) => file.startsWith(FIXTURES_DIR) && !file.endsWith(".ts"));
}

/**
 * Finds spec files that are not at <module>/<page>.spec.ts, including any
 * under shared/ (spec "spec 檔依模組與頁面放置").
 *
 * @param {string[]} files Relative paths.
 * @returns {string[]}
 */
export function findMisplacedSpecs(files) {
  return files.filter((file) => file.endsWith(SPEC_SUFFIX) && !SPEC_LOCATION.test(file));
}

/**
 * Calls `visit` on `node` and every descendant.
 *
 * @param {ts.Node | undefined} node
 * @param {(node: ts.Node) => void} visit
 */
function walk(node, visit) {
  if (node === undefined) {
    return;
  }
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/**
 * @param {ts.Node} node
 * @returns {node is ts.FunctionLikeDeclaration}
 */
function isFunctionNode(node) {
  return (
    ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isFunctionDeclaration(node)
  );
}

/** @typedef {{ index: number, prop?: string }} ParameterBinding */

/**
 * Unwraps parentheses, `await`, `!` and `as` around an expression.
 *
 * @param {ts.Expression} expression
 * @returns {ts.Expression}
 */
function unwrap(expression) {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAwaitExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isAsExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/**
 * @param {ts.SourceFile} sourceFile
 * @param {string} name
 * @returns {ts.Expression | undefined} The initialiser of a local `const name = <expr>` that is not a function.
 */
function findAliasInitializer(sourceFile, name) {
  /** @type {ts.Expression | undefined} */
  let found;
  walk(sourceFile, (node) => {
    if (
      found === undefined &&
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer !== undefined &&
      !isFunctionNode(node.initializer)
    ) {
      found = node.initializer;
    }
  });
  return found;
}

/**
 * Whether an alias initialiser names an existing object, so the alias and the
 * initialiser are the same owner: a plain identifier, a property access, or
 * the `X.context()` accessor. Anything else, such as `await context.newPage()`,
 * creates a new object, and its variable name is the owner.
 *
 * @param {ts.Expression} initializer
 * @returns {boolean}
 */
function preservesIdentity(initializer) {
  let node = initializer;
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node)
  ) {
    node = node.expression;
  }
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
    return true;
  }
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "context" &&
    node.arguments.length === 0
  );
}

/**
 * Normalised text of the exact receiver of a call: identifiers resolve through
 * a local `const x = <expr>` alias, so `ctx` after `const ctx = page.context()`
 * becomes `page.context()`, and `otherPage` stays `otherPage`.
 *
 * @param {ts.Expression} expression
 * @param {ts.SourceFile} sourceFile
 * @param {number} [depth]
 * @returns {string}
 */
function resolveKey(expression, sourceFile, depth = 0) {
  const node = unwrap(expression);
  if (ts.isIdentifier(node)) {
    const alias = depth < 4 ? findAliasInitializer(sourceFile, node.text) : undefined;
    return alias === undefined || !preservesIdentity(alias)
      ? node.text
      : resolveKey(alias, sourceFile, depth + 1);
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    return `${resolveKey(node.expression.expression, sourceFile, depth)}.${node.expression.name.text}()`;
  }
  if (ts.isPropertyAccessExpression(node)) {
    return `${resolveKey(node.expression, sourceFile, depth)}.${node.name.text}`;
  }
  return node.getText(sourceFile).replace(/\s+/g, "");
}

/**
 * @param {ts.FunctionLikeDeclaration} fn
 * @returns {Map<string, ParameterBinding>} Parameter names, and the names destructured from an object parameter, by position.
 */
function parameterBindings(fn) {
  /** @type {Map<string, ParameterBinding>} */
  const bindings = new Map();
  fn.parameters.forEach((parameter, index) => {
    if (ts.isIdentifier(parameter.name)) {
      bindings.set(parameter.name.text, { index });
    } else if (ts.isObjectBindingPattern(parameter.name)) {
      for (const element of parameter.name.elements) {
        if (ts.isIdentifier(element.name)) {
          bindings.set(element.name.text, {
            index,
            prop: (element.propertyName ?? element.name).getText(),
          });
        }
      }
    }
  });
  return bindings;
}

/**
 * Rewrites the root identifier of a receiver key from a helper's parameter to
 * what the caller supplies: `install(otherPage)` gives `otherPage`, and
 * `install({ page })` or a callback `install` given the fixtures gives `page`.
 *
 * @param {string} key
 * @param {Map<string, ParameterBinding>} bindings
 * @param {readonly ts.Expression[] | undefined} args Call arguments; undefined when used as a callback.
 * @param {ts.SourceFile} callSite
 * @returns {string}
 */
function bindKey(key, bindings, args, callSite) {
  const root = /^[A-Za-z_$][\w$]*/.exec(key);
  const binding = root === null ? undefined : bindings.get(root[0]);
  if (root === null || binding === undefined) {
    return key;
  }
  const rest = key.slice(root[0].length);
  const arg = args?.[binding.index];
  if (binding.prop === undefined) {
    return (arg === undefined ? root[0] : resolveKey(arg, callSite)) + rest;
  }
  const prop = binding.prop;
  if (arg !== undefined && ts.isObjectLiteralExpression(unwrap(arg))) {
    for (const property of /** @type {ts.ObjectLiteralExpression} */ (unwrap(arg)).properties) {
      if (ts.isShorthandPropertyAssignment(property) && property.name.text === prop) {
        return resolveKey(property.name, callSite) + rest;
      }
      if (ts.isPropertyAssignment(property) && property.name.getText() === prop) {
        return resolveKey(property.initializer, callSite) + rest;
      }
    }
  }
  return prop + rest;
}

/**
 * @param {ts.SourceFile} sourceFile
 * @param {string} name
 * @returns {ts.FunctionLikeDeclaration | undefined} A function declared under `name` in the file.
 */
function findLocalFunction(sourceFile, name) {
  /** @type {ts.FunctionLikeDeclaration | undefined} */
  let found;
  walk(sourceFile, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = node;
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer !== undefined &&
      isFunctionNode(node.initializer)
    ) {
      found = node.initializer;
    }
  });
  return found;
}

/**
 * Whether the handler passed to `<owner>.route(url, handler)` calls
 * `<its first parameter>.fetch(...)`, whatever that parameter is named.
 *
 * @param {ts.CallExpression} call
 * @param {ts.SourceFile} sourceFile
 */
function handlerFetches(call, sourceFile) {
  let handler = call.arguments[1];
  if (handler !== undefined && ts.isIdentifier(handler)) {
    handler = findLocalFunction(sourceFile, handler.text);
  }
  if (handler === undefined || !isFunctionNode(handler)) {
    return false;
  }
  const parameter = handler.parameters[0];
  if (parameter === undefined || !ts.isIdentifier(parameter.name)) {
    return false;
  }
  const name = parameter.name.text;
  let fetches = false;
  walk(handler.body, (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "fetch" &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === name
    ) {
      fetches = true;
    }
  });
  return fetches;
}

/**
 * Finds the `<receiver>.route(...)` calls whose handler fetches.
 *
 * @param {ts.SourceFile} sourceFile
 * @returns {{ node: ts.CallExpression, key: string }[]}
 */
function findFetchingRoutes(sourceFile) {
  /** @type {{ node: ts.CallExpression, key: string }[]} */
  const routes = [];
  walk(sourceFile, (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "route" &&
      handlerFetches(node, sourceFile)
    ) {
      routes.push({ node, key: resolveKey(node.expression.expression, sourceFile) });
    }
  });
  return routes;
}

/**
 * @param {ts.Node} node
 * @param {Set<ts.Node>} functions
 * @returns {boolean} Whether `node` sits inside one of `functions`.
 */
function isInside(node, functions) {
  for (let current = node.parent; current !== undefined; current = current.parent) {
    if (functions.has(current)) {
      return true;
    }
  }
  return false;
}

/** @typedef {{ keys: Set<string>, bindings: Map<string, ParameterBinding> }} Registrar */

/**
 * Finds the functions that register a fetching route, by name.
 *
 * @param {ts.SourceFile} sourceFile
 * @returns {{ byName: Map<string, Registrar>, functions: Set<ts.Node> }}
 */
function findRegisteringFunctions(sourceFile) {
  /** @type {Map<string, Registrar>} */
  const byName = new Map();
  /** @type {Set<ts.Node>} */
  const functions = new Set();
  const routes = findFetchingRoutes(sourceFile);
  walk(sourceFile, (node) => {
    /** @type {{ name: string, fn: ts.FunctionLikeDeclaration } | undefined} */
    let declared;
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) {
      declared = { name: node.name.text, fn: node };
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      isFunctionNode(node.initializer)
    ) {
      declared = { name: node.name.text, fn: node.initializer };
    }
    if (declared === undefined) {
      return;
    }
    const fn = declared.fn;
    const inner = routes.filter((route) => isInside(route.node, new Set([fn])));
    if (inner.length > 0) {
      functions.add(fn);
      byName.set(declared.name, {
        keys: new Set(inner.map((route) => route.key)),
        bindings: parameterBindings(fn),
      });
    }
  });
  return { byName, functions };
}

/**
 * @param {string} specPath
 * @param {string} specifier
 * @param {{ path: string, content: string }[]} files
 * @returns {{ path: string, content: string } | undefined} The project helper a relative import names.
 */
function resolveHelper(specPath, specifier, files) {
  if (!specifier.startsWith(".")) {
    return undefined;
  }
  const target = path.posix
    .join(path.posix.dirname(specPath), specifier)
    .replace(/\.[cm]?[jt]s$/, "");
  return files.find(
    (file) =>
      !file.path.endsWith(SPEC_SUFFIX) &&
      file.path.endsWith(".ts") &&
      file.path.replace(/\.ts$/, "") === target,
  );
}

/**
 * @param {ts.Node} node
 * @param {ts.SourceFile} sourceFile
 */
function lineOf(node, sourceFile) {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}

/**
 * Finds spec files that register a route whose handler calls `fetch` on its
 * request and do not wait for it in a `test.afterEach` (spec "呼叫 route.fetch()
 * 的攔截器在測試結束前收乾淨"). The check reads the TypeScript syntax tree, so
 * comments and strings never count.
 *
 * A route is found when it is registered in the spec, or in a function the spec
 * calls (or passes as the callback of `test`, `test.beforeEach`,
 * `test.beforeAll` or `test.describe`) that is declared in the spec or imported
 * one level from a project helper, under any handler parameter name. Its owner
 * is the exact receiver: `page`, `otherPage`, `page.context()` and so on. A
 * local `const ctx = page.context()` resolves to `page.context()`, so `ctx` and
 * `page.context()` are the same owner but a separate `context` fixture is not.
 * A helper's parameter is mapped to the argument at the call site
 * (`install(otherPage)`, `install({ page })`) or, as a callback, to the fixture
 * name it destructures.
 *
 * Each site needs a `test.afterEach` whose scope (the file or the enclosing
 * `test.describe`) contains it and whose body calls
 * `<same owner>.unrouteAll({ behavior: "wait" })`. An `unrouteAll` call with
 * `behavior: "ignoreErrors"` in such a file is also a violation. An unroute at
 * the end of a test body does not count: it is skipped when an assertion throws.
 *
 * Documented limits (not detected): second-level imports, handlers held in a
 * non-function variable, `routeFromHAR`, and owners passed through more than
 * one indirection. A same-named `const` elsewhere in the file may shadow an alias.
 *
 * @param {{ path: string, content: string }[]} files All files of the package.
 * @returns {{ path: string, reason: string }[]}
 */
export function findUncleanedFetchInterceptors(files) {
  /** @type {{ path: string, reason: string }[]} */
  const hits = [];
  const CALLBACK_HOSTS = new Set(["test", "test.beforeEach", "test.beforeAll", "test.describe"]);
  for (const file of files.filter((candidate) => candidate.path.endsWith(SPEC_SUFFIX))) {
    const sourceFile = ts.createSourceFile(
      file.path,
      file.content,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );
    const local = findRegisteringFunctions(sourceFile);

    /** @type {Map<string, { registrar: Registrar, source: ts.SourceFile }>} */
    const registrars = new Map();
    for (const [name, registrar] of local.byName) {
      registrars.set(name, { registrar, source: sourceFile });
    }
    for (const statement of sourceFile.statements) {
      if (
        !ts.isImportDeclaration(statement) ||
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        statement.importClause?.namedBindings === undefined ||
        !ts.isNamedImports(statement.importClause.namedBindings)
      ) {
        continue;
      }
      const helper = resolveHelper(file.path, statement.moduleSpecifier.text, files);
      if (helper === undefined) {
        continue;
      }
      const helperSource = ts.createSourceFile(
        helper.path,
        helper.content,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS,
      );
      const { byName } = findRegisteringFunctions(helperSource);
      for (const element of statement.importClause.namedBindings.elements) {
        const registrar = byName.get((element.propertyName ?? element.name).text);
        if (registrar !== undefined) {
          registrars.set(element.name.text, { registrar, source: helperSource });
        }
      }
    }

    /** @type {{ node: ts.Node, key: string }[]} */
    const sites = [];
    for (const route of findFetchingRoutes(sourceFile)) {
      if (!isInside(route.node, local.functions)) {
        sites.push(route);
      }
    }
    /**
     * @param {ts.Node} node The call or callback reference.
     * @param {string} name The registrar's local name.
     * @param {readonly ts.Expression[] | undefined} args
     */
    const addRegistrarSites = (node, name, args) => {
      const entry = registrars.get(name);
      if (entry === undefined) {
        return;
      }
      for (const key of entry.registrar.keys) {
        sites.push({ node, key: bindKey(key, entry.registrar.bindings, args, sourceFile) });
      }
    };
    walk(sourceFile, (node) => {
      if (!ts.isCallExpression(node)) {
        return;
      }
      if (ts.isIdentifier(node.expression)) {
        addRegistrarSites(node, node.expression.text, node.arguments);
      }
      if (CALLBACK_HOSTS.has(node.expression.getText(sourceFile))) {
        for (const argument of node.arguments) {
          if (ts.isIdentifier(argument)) {
            addRegistrarSites(argument, argument.text, undefined);
          }
        }
      }
    });
    if (sites.length === 0) {
      continue;
    }

    /** @type {{ scope: ts.Node, owners: Set<string> }[]} */
    const hooks = [];
    let ignoresErrors = false;
    /**
     * @param {ts.CallExpression} call
     * @param {string} behavior
     */
    const hasBehavior = (call, behavior) => {
      const options = call.arguments[0];
      return (
        options !== undefined &&
        ts.isObjectLiteralExpression(options) &&
        options.properties.some(
          (property) =>
            ts.isPropertyAssignment(property) &&
            property.name.getText(sourceFile) === "behavior" &&
            ts.isStringLiteralLike(property.initializer) &&
            property.initializer.text === behavior,
        )
      );
    };
    walk(sourceFile, (node) => {
      if (!ts.isCallExpression(node)) {
        return;
      }
      const callee = node.expression;
      if (
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === "unrouteAll" &&
        hasBehavior(node, "ignoreErrors")
      ) {
        ignoresErrors = true;
      }
      if (
        ts.isPropertyAccessExpression(callee) &&
        ts.isIdentifier(callee.expression) &&
        callee.expression.text === "test" &&
        callee.name.text === "afterEach"
      ) {
        const callback = node.arguments[node.arguments.length - 1];
        if (callback === undefined || !isFunctionNode(callback)) {
          return;
        }
        /** @type {Set<string>} */
        const owners = new Set();
        walk(callback.body, (inner) => {
          if (
            ts.isCallExpression(inner) &&
            ts.isPropertyAccessExpression(inner.expression) &&
            inner.expression.name.text === "unrouteAll" &&
            hasBehavior(inner, "wait")
          ) {
            owners.add(resolveKey(inner.expression.expression, sourceFile));
          }
        });
        hooks.push({ scope: node.parent.parent ?? sourceFile, owners });
      }
    });

    for (const site of sites) {
      const covered = hooks.some(
        (hook) =>
          hook.owners.has(site.key) &&
          hook.scope.pos <= site.node.pos &&
          site.node.end <= hook.scope.end,
      );
      if (!covered) {
        hits.push({
          path: file.path,
          reason: `line ${lineOf(site.node, sourceFile)}: no test.afterEach covering this ${site.key}.route with ${site.key}.unrouteAll({ behavior: "wait" })`,
        });
      }
    }
    if (ignoresErrors) {
      hits.push({ path: file.path, reason: 'unrouteAll with behavior "ignoreErrors"' });
    }
  }
  return hits;
}
