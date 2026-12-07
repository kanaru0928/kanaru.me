/**
 * 名前で選べるターゲットの一覧
 */
import { createGoTarget } from "./go-target.ts";
import { createLambdaTarget } from "./lambda-target.ts";
import type { TargetFactory } from "./target.ts";
import { createTsTarget } from "./ts-target.ts";

export const targets: Record<string, TargetFactory> = {
	go: createGoTarget,
	ts: createTsTarget,
	lambda: createLambdaTarget,
};

/** 環境変数 CMS_ORACLE_TARGET でターゲットを選ぶ（既定は go） */
export function resolveTargetFactory(): {
	name: string;
	factory: TargetFactory;
} {
	const name = process.env.CMS_ORACLE_TARGET ?? "go";
	const factory = targets[name];
	if (factory === undefined) {
		throw new Error(
			`unknown target: ${name} (available: ${Object.keys(targets).join(", ")})`,
		);
	}
	return { name, factory };
}
