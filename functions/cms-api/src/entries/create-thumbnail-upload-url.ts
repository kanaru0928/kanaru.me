import { createThumbnailUploadUrlHandler } from "../handlers.ts";
import { createOperationsFromEnv } from "../operations.ts";

export const handler = createThumbnailUploadUrlHandler(
	createOperationsFromEnv(),
);
