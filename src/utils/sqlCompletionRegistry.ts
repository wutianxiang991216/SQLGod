export interface SchemaCompletionContext {
  tables: { name: string; columns: string[] }[];
  views: string[];
}

let activeContextProvider: (() => SchemaCompletionContext) | null = null;

export function setSchemaCompletionProvider(fn: () => SchemaCompletionContext): void {
  activeContextProvider = fn;
}

export function getSchemaCompletionProvider(): (() => SchemaCompletionContext) | null {
  return activeContextProvider;
}
