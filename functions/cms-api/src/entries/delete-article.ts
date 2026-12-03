import { createDeleteArticleHandler } from "../handlers.ts";
import { createOperationsFromEnv } from "../operations.ts";

export const handler = createDeleteArticleHandler(createOperationsFromEnv());
