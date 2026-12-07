/**
 * 名前で選べるターゲットの一覧
 */
import { createLambdaTarget } from "./lambda-target.ts";
import type { TargetFactory } from "./target.ts";
import { createTsTarget } from "./ts-target.ts";

export const targets: Record<string, TargetFactory> = {
	ts: createTsTarget,
	lambda: createLambdaTarget,
};

/** 環境変数 CMS_ORACLE_TARGET でターゲットを選ぶ（既定は ts） */
export function resolveTargetFactory(): {
	name: string;
	factory: TargetFactory;
} {
	const name = process.env.CMS_ORACLE_TARGET ?? "ts";
	const factory = targets[name];
	if (factory === undefined) {
		throw new Error(
			`unknown target: ${name} (available: ${Object.keys(targets).join(", ")})`,
		);
	}
	return { name, factory };
}
