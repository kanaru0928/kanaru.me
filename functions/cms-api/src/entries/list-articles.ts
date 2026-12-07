import { createListArticlesHandler } from "../handlers.ts";
import { createOperationsFromEnv } from "../operations.ts";

export const handler = createListArticlesHandler(createOperationsFromEnv());
