/**
 * オラクルが使うローカル環境（cms/compose.yaml の dynamodb-local と garage）の設定
 */

export interface OracleEnvironment {
	region: string;
	credentials: { accessKeyId: string; secretAccessKey: string };
	dynamodbEndpoint: string;
	tableName: string;
	/** S3 の API エンドポイント（パス形式でアクセスする場合に使う） */
	s3Endpoint: string;
	/** 仮想ホスト形式の URL で使う S3 のルートドメイン（garage.toml の s3_api.root_domain） */
	s3VirtualHostEndpoint: string;
	contentBucket: string;
	contentPrefix: string;
	thumbnailBucket: string;
}

export const oracleEnvironment: OracleEnvironment = {
	// garage.toml の s3_region と一致させる。dynamodb-local（-sharedDb）はリージョンを区別しない
	region: "garage",
	// dynamodb-local は英数字以外を含むアクセスキーを拒否するため、garage の既定キーではなく英数字のみのキーを garage に登録して使う
	credentials: {
		accessKeyId: `GK${"0".repeat(24)}`,
		secretAccessKey: "0".repeat(64),
	},
	dynamodbEndpoint: "http://localhost:8000",
	tableName: "cms-oracle-articles",
	s3Endpoint: "http://localhost:3900",
	s3VirtualHostEndpoint: "http://s3.garage.localhost:3900",
	contentBucket: "cms-oracle-content",
	// 本番の S3_PREFIX（infrastructure の CMS_CONTENT_PREFIX + "/"）と揃える
	contentPrefix: "contents/",
	thumbnailBucket: "cms-oracle-thumbnail",
};

/** garage の管理 API（cms/garage.toml の admin） */
export const garageAdmin = {
	endpoint: "http://localhost:3903",
	token: "YfDRcauVk/YeWML/MdEptdBG7dWL/hRVT6XpQr0YEs0=",
};
