/**
 * シナリオとステップの定義
 */

export type Step =
	| {
			kind: "list";
			name: string;
			authenticated: boolean;
			query: Record<string, string>;
	  }
	| { kind: "read"; name: string; authenticated: boolean; slug: string }
	| { kind: "upsert"; name: string; slug: string; body: unknown }
	| { kind: "delete"; name: string; slug: string }
	| {
			kind: "thumbnailUploadUrl";
			name: string;
			body: unknown;
			/** 成功時に、発行された URL へオラクルが実際にアップロードを試みる */
			uploads?: ThumbnailUpload[];
	  }
	| {
			/** ターゲットを介さず、記事ベースの PV を直接書き換える */
			kind: "setPv";
			name: string;
			slug: string;
			pv: number;
	  };

export interface ThumbnailUpload {
	name: string;
	/** アップロードする本文（UTF-8 のバイト列として送る） */
	body: string;
	headers: Record<string, string>;
}

export interface Scenario {
	id: string;
	description: string;
	steps: Step[];
}
