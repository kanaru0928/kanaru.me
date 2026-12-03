import { createUpsertArticleHandler } from "../handlers.ts";
import { createOperationsFromEnv } from "../operations.ts";

export const handler = createUpsertArticleHandler(createOperationsFromEnv());
