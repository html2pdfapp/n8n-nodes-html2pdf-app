import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { jsonParse, NodeOperationError } from 'n8n-workflow';

const MAX_CSS_BYTES = 100 * 1024;

const INTEGER_OPTIONS: Record<string, { label: string; min: number; max?: number }> = {
	width: { label: 'Page Width', min: 1 },
	height: { label: 'Page Height', min: 1 },
	marginTop: { label: 'Margin Top', min: 0 },
	marginRight: { label: 'Margin Right', min: 0 },
	marginBottom: { label: 'Margin Bottom', min: 0 },
	marginLeft: { label: 'Margin Left', min: 0 },
	waitFor: { label: 'Rendering Delay', min: 0, max: 10 },
};

type Fail = (message: string, description?: string) => NodeOperationError;

function getText(context: IExecuteFunctions, name: string, itemIndex: number) {
	// An expression can return any type, whatever the type of the field.
	return String(context.getNodeParameter(name, itemIndex, '') ?? '').trim();
}

function failFor(context: IExecuteFunctions, itemIndex: number): Fail {
	return (message, description) =>
		new NodeOperationError(context.getNode(), message, { description, itemIndex });
}

export function getOutputSettings(context: IExecuteFunctions, itemIndex: number) {
	const binaryPropertyName = getText(context, 'binaryPropertyName', itemIndex);
	if (!binaryPropertyName) {
		throw failFor(context, itemIndex)("'Put Output File in Field' is empty");
	}

	const name = getText(context, 'fileName', itemIndex).replace(/[\\/]/g, '_') || 'document.pdf';
	const fileName = name.toLowerCase().endsWith('.pdf') ? name : `${name}.pdf`;

	return { binaryPropertyName, fileName };
}

function getUrl(context: IExecuteFunctions, itemIndex: number, fail: Fail) {
	const url = getText(context, 'url', itemIndex);
	const description = 'Enter a full address that starts with http:// or https://';

	let protocol: string;
	try {
		({ protocol } = new URL(url));
	} catch {
		throw fail("'URL' is not a valid web address", description);
	}
	if (protocol !== 'http:' && protocol !== 'https:') {
		throw fail("'URL' must be an HTTP or HTTPS address", description);
	}

	return url;
}

function getTemplateId(context: IExecuteFunctions, itemIndex: number, fail: Fail) {
	const id = getText(context, 'templateId', itemIndex);
	if (!id) {
		throw fail("'Template ID' is empty", 'Copy the ID from the template card in your dashboard.');
	}
	if (id.includes(':')) {
		throw fail(
			"'Template ID' must not include a version",
			"Remove the colon and everything after it, then choose the version in 'Template Version'.",
		);
	}

	const version = context.getNodeParameter('templateVersion', itemIndex) as string;
	if (version !== 'number') {
		return `${id}:${version}`;
	}

	const versionNumber = Number(context.getNodeParameter('templateVersionNumber', itemIndex));
	if (!Number.isInteger(versionNumber) || versionNumber < 1) {
		throw fail("'Version Number' must be a whole number of 1 or more");
	}
	return `${id}:${versionNumber}`;
}

function getTemplateData(context: IExecuteFunctions, itemIndex: number, fail: Fail) {
	let data = context.getNodeParameter('templateData', itemIndex) as unknown;

	if (typeof data === 'string') {
		try {
			data = jsonParse(data);
		} catch {
			// The parser's own message quotes the JSON, which can hold personal data.
			throw fail(
				"'Template Data' is not valid JSON",
				'Check for missing quotes, commas and brackets. To pass values from earlier nodes, set the whole field to an expression such as {{ $json }}, so that n8n takes care of quotes and line breaks.',
			);
		}
	}
	if (typeof data !== 'object' || data === null || Array.isArray(data)) {
		throw fail(
			"'Template Data' must be a JSON object",
			'Wrap a list in an object, for example { "items": [ ... ] }.',
		);
	}

	return data as IDataObject;
}

function getPdfOptions(context: IExecuteFunctions, itemIndex: number, fail: Fail) {
	const rawOptions = context.getNodeParameter('options', itemIndex, {}) as IDataObject;

	// Only what the user added is sent, because any value sent overrides the template's own setting.
	const options = Object.fromEntries(
		Object.entries(rawOptions).filter(
			([, value]) => value !== undefined && value !== null && value !== '',
		),
	) as IDataObject;

	for (const [name, { label, min, max }] of Object.entries(INTEGER_OPTIONS)) {
		const value = options[name];
		if (value === undefined) continue;
		if (
			!Number.isInteger(value) ||
			(value as number) < min ||
			(value as number) > (max ?? Infinity)
		) {
			throw fail(
				`'${label}' must be a whole number ${max === undefined ? `of ${min} or more` : `from ${min} to ${max}`}`,
			);
		}
	}

	const { scale, css, width, height, singlePage } = options;
	if (scale !== undefined && !(typeof scale === 'number' && scale >= 0.1 && scale <= 2)) {
		throw fail("'Scale' must be a number from 0.1 to 2");
	}
	if (css !== undefined && Buffer.byteLength(String(css)) > MAX_CSS_BYTES) {
		throw fail("'Custom CSS' is larger than 100 KB");
	}
	if (!singlePage && (width === undefined) !== (height === undefined)) {
		throw fail(
			"'Page Width' and 'Page Height' must be set together",
			"Only with 'Single Page' turned on can the width be set alone.",
		);
	}

	return options;
}

export function buildRequestBody(context: IExecuteFunctions, itemIndex: number): IDataObject {
	const fail = failFor(context, itemIndex);
	const operation = context.getNodeParameter('operation', itemIndex) as string;
	const options = getPdfOptions(context, itemIndex, fail);

	switch (operation) {
		case 'html': {
			const html = String(context.getNodeParameter('html', itemIndex, '') ?? '');
			if (!html.trim()) {
				throw fail("'HTML' is empty");
			}
			return { ...options, html };
		}
		case 'url':
			return { ...options, url: getUrl(context, itemIndex, fail) };
		case 'template':
			return {
				...options,
				templateId: getTemplateId(context, itemIndex, fail),
				data: getTemplateData(context, itemIndex, fail),
			};
		default:
			throw fail(`The operation '${operation}' is not supported`);
	}
}
