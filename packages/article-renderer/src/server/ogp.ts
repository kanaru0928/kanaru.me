import ogs from "open-graph-scraper";

export type OGPData = {
	url: string;
	title?: string;
	image?: string;
	siteName?: string;
};

export type OGPResult =
	| { success: true; data: OGPData }
	| { success: false; error: string; url: string };

const OGP_TIMEOUT = 5000;
const OGP_CACHE = new Map<string, OGPData>();

/**
 * URLからOGP情報を取得
 */
export async function fetchOGP(url: string): Promise<OGPResult> {
	const cached = OGP_CACHE.get(url);
	if (cached) {
		return { success: true, data: cached };
	}

	try {
		const { result, error } = await ogs({
			url,
			timeout: OGP_TIMEOUT,
			fetchOptions: {
				headers: {
					"user-agent":
						"Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
				},
			},
		});

		if (error || !result.success) {
			return {
				success: false,
				error: "Failed to fetch OGP data",
				url,
			};
		}

		const ogpData: OGPData = {
			url,
			title: result.ogTitle,
			image: result.ogImage?.[0]?.url,
			siteName: result.ogSiteName,
		};

		OGP_CACHE.set(url, ogpData);

		return { success: true, data: ogpData };
	} catch (error) {
		return {
			success: false,
			error: error instanceof Error ? error.message : "Unknown error",
			url,
		};
	}
}

/**
 * URLからOGP情報を取得し、失敗した場合はURLのみを返す
 */
export async function fetchOGPData(url: string): Promise<OGPData> {
	const result = await fetchOGP(url);
	return result.success ? result.data : { url };
}
