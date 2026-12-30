import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	IN8nHttpFullResponse,
} from 'n8n-workflow';
import { jsonParse, NodeApiError } from 'n8n-workflow';

const GENERATE_URL = 'https://api.html2pdf.app/v1/generate';

// The API documents no limit of its own. Waiting (10 s) and scrolling (12 s) come before rendering,
// so this leaves ample time for a heavy page.
const TIMEOUT_MS = 120_000;

const MAX_API_MESSAGE_LENGTH = 500;

const STATUS_MESSAGES: Record<number, string> = {
	400: 'HTML2PDF.app could not generate the PDF from this request',
	401: 'The HTML2PDF.app API key is missing or not valid',
	403: 'Your HTML2PDF.app plan limit has been reached',
	404: 'The template or template version was not found',
	409: 'The template is empty or has no live version',
	413: 'The document is too large for HTML2PDF.app',
	422: 'The template could not be filled with the template data',
	429: 'HTML2PDF.app is receiving too many requests',
};

const STATUS_HINTS: Record<number, string> = {
	400: "Check the page address and the values in 'PDF Options'.",
	401: 'Check the API key in the HTML2PDF.app credential.',
	403: 'Check the credits, parallel conversions and PDF size included in your plan.',
	404: "Check 'Template ID' and 'Template Version'. Both must exist in the account the API key belongs to.",
	409: 'Add HTML to the template or make a version live in the HTML2PDF.app dashboard.',
	413: "A request can be up to 5 MB. For a larger page, use the 'Generate PDF From URL' operation.",
	422: "Check that 'Template Data' has the values the template expects.",
	429: 'Wait a moment, then send fewer requests at the same time.',
};

function apiError(
	context: IExecuteFunctions,
	itemIndex: number,
	message: string,
	description: string,
	statusCode?: number,
) {
	// Only these texts go into the error. The original HTTP error also holds the request, and with it
	// the API key and the document.
	return new NodeApiError(
		context.getNode(),
		{ message },
		{ message, description, httpCode: statusCode?.toString(), itemIndex },
	);
}

function connectionError(context: IExecuteFunctions, itemIndex: number, error: unknown) {
	const { code, cause, message, messages } = error as {
		code?: string;
		cause?: { code?: string; message?: string };
		message?: string;
		messages?: string[];
	};
	const errorCode = cause?.code ?? code;
	const isTimeout =
		errorCode === 'ECONNABORTED' ||
		errorCode === 'ETIMEDOUT' ||
		[message, cause?.message, ...(messages ?? [])].some((text) =>
			/timeout|timed out/i.test(text ?? ''),
		);

	if (isTimeout) {
		return apiError(
			context,
			itemIndex,
			'HTML2PDF.app did not respond in time',
			'The PDF may still have been generated and counted against your credits, so check your usage before running this again. A page that loads less renders faster.',
		);
	}

	return apiError(
		context,
		itemIndex,
		'Could not connect to HTML2PDF.app',
		`Check the network connection of your n8n instance.${errorCode ? ` Code: ${errorCode}` : ''}`,
	);
}

function statusError(
	context: IExecuteFunctions,
	itemIndex: number,
	statusCode: number,
	body: unknown,
) {
	const parsed = jsonParse<IDataObject | null>(Buffer.isBuffer(body) ? body.toString() : '', {
		fallbackValue: null,
	});
	const apiMessage =
		typeof parsed?.message === 'string' ? parsed.message.slice(0, MAX_API_MESSAGE_LENGTH) : '';

	const message =
		STATUS_MESSAGES[statusCode] ??
		(statusCode >= 500
			? 'HTML2PDF.app is temporarily unable to handle the request'
			: `HTML2PDF.app answered with the unexpected status ${statusCode}`);
	const hint = STATUS_HINTS[statusCode] ?? 'Try again later.';

	return apiError(
		context,
		itemIndex,
		message,
		apiMessage ? `${hint} HTML2PDF.app says: ${apiMessage}` : hint,
		statusCode,
	);
}

export async function generatePdf(
	context: IExecuteFunctions,
	itemIndex: number,
	body: IDataObject,
): Promise<Buffer> {
	const options: IHttpRequestOptions = {
		method: 'POST',
		url: GENERATE_URL,
		headers: { 'Content-Type': 'application/json' },
		body,
		encoding: 'arraybuffer',
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		timeout: TIMEOUT_MS,
	};

	let response: IN8nHttpFullResponse;
	try {
		response = await context.helpers.httpRequestWithAuthentication.call(
			context,
			'html2PdfAppApi',
			options,
		);
	} catch (error) {
		throw connectionError(context, itemIndex, error);
	}

	if (response.statusCode !== 200) {
		throw statusError(context, itemIndex, response.statusCode, response.body);
	}

	// The signature may follow some leading bytes; PDF readers look for it in the first 1024.
	const pdf = response.body;
	if (!Buffer.isBuffer(pdf) || !pdf.subarray(0, 1024).includes('%PDF-')) {
		throw apiError(
			context,
			itemIndex,
			'HTML2PDF.app did not return a PDF',
			'The response was received but is not a PDF document. Try again later.',
		);
	}

	return pdf;
}
