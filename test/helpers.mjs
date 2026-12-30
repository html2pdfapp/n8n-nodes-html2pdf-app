import { createRequire } from 'node:module';

// The tests run against the compiled output, because that is what gets published.
const require = createRequire(import.meta.url);
const { Html2PdfApp } = require('../dist/nodes/Html2PdfApp/Html2PdfApp.node.js');
export const { NodeApiError, NodeOperationError } = require('n8n-workflow');

export const node = new Html2PdfApp();
export const API_KEY = 'secret-api-key';
export const PDF = Buffer.from('%PDF-1.7\nfake document');

const DEFAULTS = {
	operation: 'html',
	html: '<h1>Hi</h1>',
	templateVersion: 'live',
	fileName: 'document.pdf',
	binaryPropertyName: 'data',
	options: {},
};

export const pdfResponse = () => ({ statusCode: 200, headers: {}, body: PDF });

export const errorResponse = (statusCode, message, errorCode = 1) => ({
	statusCode,
	headers: {},
	body: Buffer.from(JSON.stringify({ errorCode, message })),
});

/**
 * Runs the node with a stubbed HTTP helper. `params` holds the parameters of every item, or a list
 * with those of each item. `respond` gets the item's position and returns or throws the answer.
 */
export async function run({
	params = {},
	items = [{ json: {} }],
	respond = pdfResponse,
	continueOnFail = false,
	onError,
} = {}) {
	const requests = [];
	const context = {
		getInputData: () => items,
		getNode: () => ({ name: 'HTML2PDF.app', type: 'html2PdfApp', typeVersion: 1, onError }),
		continueOnFail: () => continueOnFail,
		getNodeParameter(name, index, fallback) {
			const own = Array.isArray(params) ? params[index] : params;
			return { ...DEFAULTS, ...own }[name] ?? fallback;
		},
		helpers: {
			async httpRequestWithAuthentication(credential, options) {
				requests.push({ credential, options });
				return await respond(requests.length - 1, options);
			},
			prepareBinaryData: async (buffer, fileName, mimeType) => ({
				data: buffer.toString('base64'),
				fileName,
				mimeType,
			}),
		},
	};

	const result = { requests, bodies: () => requests.map(({ options }) => options.body) };
	try {
		[result.output] = await node.execute.call(context);
	} catch (error) {
		result.error = error;
	}
	return result;
}
