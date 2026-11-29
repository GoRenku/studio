import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Core's modules for Project folders, databases, account state and the files that ship with Renku on this computer. */
const LOCAL_CORE_MODULE = /\/core\/(?:dist|src)\/server\/(?:project-files\/local-|account-state\/local-|product-files\/local-|database\/host\/local-|database\/lifecycle\/|core-host\/local-)/;
/** Packages that open a database file on this computer or migrate it with Drizzle Kit. */
const LOCAL_DATABASE_PACKAGE = /^(?:better-sqlite3|drizzle-kit|drizzle-orm\/better-sqlite3(?:\/.*)?)$/;
const CORE_PACKAGE = /^@gorenku\/studio-core(?:\/|$)/;

/** The modules that run in the cloud: everything in src/ except tests and test support. */
function runtimeSourceFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'testing' ? [] : runtimeSourceFiles(entryPath);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [entryPath] : [];
  });
}

function openProgram(rootNames: string[]): ts.Program {
  const configPath = path.join(packageRoot, 'tsconfig.json');
  const config = ts.parseJsonConfigFileContent(ts.readConfigFile(configPath, ts.sys.readFile).config, ts.sys, packageRoot);
  return ts.createProgram({ rootNames, options: config.options });
}

/** Where each value a module imports from Core is declared, by binding name. */
function coreValueDeclarations(checker: ts.TypeChecker, declaration: ts.ImportDeclaration): { name: string; files: string[] }[] {
  const bindings = declaration.importClause?.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) return [];
  return bindings.elements
    .filter((element) => !element.isTypeOnly)
    .map((element) => {
      const symbol = checker.getSymbolAtLocation(element.name);
      const original = symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      return { name: element.name.text, files: (original?.declarations ?? []).map((node) => node.getSourceFile().fileName) };
    });
}

function boundaryOffenses(program: ts.Program, file: string): string[] {
  const checker = program.getTypeChecker();
  const module = path.relative(packageRoot, file);
  const offenses: string[] = [];
  for (const statement of program.getSourceFile(file)!.statements) {
    if (!ts.isImportDeclaration(statement) || statement.importClause?.isTypeOnly) continue;
    const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
    if (LOCAL_DATABASE_PACKAGE.test(specifier)) offenses.push(`${module} imports ${specifier}`);
    if (!CORE_PACKAGE.test(specifier)) continue;
    const bindings = statement.importClause?.namedBindings;
    if (statement.importClause?.name || (bindings && ts.isNamespaceImport(bindings))) {
      offenses.push(`${module} imports ${specifier} without naming what it uses`);
    }
    for (const { name, files } of coreValueDeclarations(checker, statement)) {
      if (files.length === 0) offenses.push(`${module}: ${name} from ${specifier} does not resolve`);
      for (const declared of files.filter((declaredIn) => LOCAL_CORE_MODULE.test(declaredIn))) {
        offenses.push(`${module}: ${name} from ${specifier} is declared in ${declared}`);
      }
    }
  }
  return offenses;
}

describe('cloud runtime boundaries', () => {
  it('keeps Core\'s implementations for this computer out of the cloud runtime', () => {
    const files = runtimeSourceFiles(path.join(packageRoot, 'src'));
    const program = openProgram(files);
    expect(files.flatMap((file) => boundaryOffenses(program, file))).toEqual([]);
  });

  it('reaches WorkOS from one module only', () => {
    const callers = runtimeSourceFiles(path.join(packageRoot, 'src'))
      .filter((file) => readFileSync(file, 'utf8').includes('WORKOS_API_ORIGIN'))
      .map((file) => path.relative(packageRoot, file));
    expect(callers).toHaveLength(1);
  });
});
