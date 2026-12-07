/**
 * Go 実装の認証（KCMS-Authorization ヘッダーの Bearer トークンを JWKS で検証）を通すための鍵と JWKS 配信
 */
import { createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const keyId = "cms-oracle";

export interface JwtIssuer {
	jwksUrl: string;
	signToken(): string;
	close(): Promise<void>;
}

function base64url(value: string | Buffer): string {
	return Buffer.from(value).toString("base64url");
}

function signJwt(privateKey: KeyObject): string {
	const now = Math.floor(Date.now() / 1000);
	const header = base64url(
		JSON.stringify({ alg: "RS256", typ: "JWT", kid: keyId }),
	);
	const payload = base64url(
		JSON.stringify({ sub: "cms-oracle", iat: now, exp: now + 60 * 60 }),
	);
	const signer = createSign("RSA-SHA256");
	signer.update(`${header}.${payload}`);
	return `${header}.${payload}.${base64url(signer.sign(privateKey))}`;
}

/** RSA 鍵を生成し、公開鍵を JWKS としてローカルの HTTP サーバで配信する */
export async function startJwtIssuer(): Promise<JwtIssuer> {
	const { publicKey, privateKey } = generateKeyPairSync("rsa", {
		modulusLength: 2048,
	});
	const jwks = JSON.stringify({
		keys: [
			{
				...publicKey.export({ format: "jwk" }),
				kid: keyId,
				alg: "RS256",
				use: "sig",
			},
		],
	});

	const server: Server = createServer((_request, response) => {
		response.writeHead(200, { "Content-Type": "application/json" });
		response.end(jwks);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;

	return {
		jwksUrl: `http://127.0.0.1:${port}/.well-known/jwks.json`,
		signToken: () => signJwt(privateKey),
		close: () =>
			new Promise<void>((resolve, reject) =>
				server.close((error) => (error ? reject(error) : resolve())),
			),
	};
}
