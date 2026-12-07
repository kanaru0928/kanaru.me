import { createReadArticleHandler } from "../handlers.ts";
import { createOperationsFromEnv } from "../operations.ts";

export const handler = createReadArticleHandler(createOperationsFromEnv());
