import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { test } from 'node:test';

import { API_KEY, errorResponse, NodeApiError, PDF, pdfResponse, run } from './helpers.mjs';

const HTML = '<p>confidential document</p>';

function assertNoSecrets(error) {
	const everything = inspect(error, { depth: 20, showHidden: true }) + JSON.stringify(error);
	assert.ok(!everything.includes(API_KEY), 'the API key must not be in the error');
	assert.ok(!everything.includes('confidential'), 'the document must not be in the error');
}

test('the PDF becomes binary data and the input is kept', async () => {
	const json = { id: 7, nested: { a: [1] } };
	const logo = { data: 'eA==', mimeType: 'image/png' };
	const { output } = await run({
		params: { fileName: 'invoice-7', binaryPropertyName: 'pdf' },
		items: [{ json, binary: { logo } }],
	});
	assert.deepEqual(output, [
		{
			json,
			binary: {
				logo,
				pdf: {
					data: PDF.toString('base64'),
					fileName: 'invoice-7.pdf',
					mimeType: 'application/pdf',
				},
			},
			pairedItem: { item: 0 },
		},
	]);
});

test('file names', async () => {
	for (const [fileName, expected] of [
		['a.PDF', 'a.PDF'],
		['', 'document.pdf'],
		['../a/b.pdf', '.._a_b.pdf'],
	]) {
		const { output } = await run({ params: { fileName } });
		assert.equal(output[0].binary.data.fileName, expected);
	}
	assert.match((await run({ params: { binaryPropertyName: '' } })).error.message, /is empty/);
});

test('one request and one PDF per item', async () => {
	const { output, bodies } = await run({
		params: [{ html: 'a' }, { html: 'b' }, { html: 'c' }],
		items: [{ json: { n: 0 } }, { json: { n: 1 } }, { json: { n: 2 } }],
	});
	assert.deepEqual(bodies(), [{ html: 'a' }, { html: 'b' }, { html: 'c' }]);
	assert.deepEqual(
		output.map(({ json, pairedItem }) => [json.n, pairedItem.item]),
		[
			[0, 0],
			[1, 1],
			[2, 2],
		],
	);
});

test('no items', async () => {
	const { output, requests } = await run({ items: [] });
	assert.deepEqual([output, requests], [[], []]);
});

for (const [status, pattern] of [
	[400, /could not generate the PDF/],
	[401, /API key is missing or not valid/],
	[403, /plan limit/],
	[404, /template or template version was not found/],
	[409, /empty or has no live version/],
	[422, /could not be filled/],
	[429, /too many requests/],
	[500, /temporarily unable/],
	[418, /unexpected status 418/],
]) {
	test(`status ${status}`, async () => {
		const { error, requests } = await run({
			params: { html: HTML },
			respond: () => errorResponse(status, 'Reason from the API'),
		});
		assert.ok(error instanceof NodeApiError);
		assert.match(error.message, pattern);
		assert.match(error.description, /Reason from the API/);
		assert.equal(error.httpCode, String(status));
		assert.equal(error.context.itemIndex, 0);
		assert.equal(requests.length, 1, 'a request must never be repeated');
		assertNoSecrets(error);
	});
}

test('long and unreadable API messages', async () => {
	const long = await run({ respond: () => errorResponse(400, 'x'.repeat(9000)) });
	assert.ok(long.error.description.length < 700);
	const html = await run({
		respond: () => ({ statusCode: 502, headers: {}, body: Buffer.from('<html>Bad gateway') }),
	});
	assert.match(html.error.message, /temporarily unable/);
	assert.doesNotMatch(html.error.description, /<html>/);
});

test('successful responses without a PDF', async () => {
	for (const body of [Buffer.from('{"ok":true}'), Buffer.alloc(0), '%PDF-1.7', undefined]) {
		const { error } = await run({ respond: () => ({ statusCode: 200, headers: {}, body }) });
		assert.ok(error instanceof NodeApiError);
		assert.match(error.message, /did not return a PDF/);
	}
	const { error } = await run({ respond: () => ({ statusCode: 202, headers: {}, body: PDF }) });
	assert.match(error.message, /unexpected status 202/);
});

test('timeouts and network failures do not expose the request', async () => {
	// Shaped like n8n's helper: a NodeApiError around the axios error, which holds the request.
	const failWith = (code, message) => () => {
		const cause = Object.assign(new Error(message), {
			code,
			config: { headers: { 'X-API-Key': API_KEY }, data: HTML },
		});
		throw new NodeApiError({ name: 'x' }, cause);
	};
	for (const [code, message, pattern] of [
		['ECONNABORTED', 'timeout of 120000ms exceeded', /did not respond in time/],
		['ETIMEDOUT', 'connect ETIMEDOUT', /did not respond in time/],
		['ENOTFOUND', 'getaddrinfo ENOTFOUND api.html2pdf.app', /Could not connect/],
		['ECONNRESET', 'socket hang up', /Could not connect/],
	]) {
		const { error, requests } = await run({
			params: { html: HTML },
			respond: failWith(code, message),
		});
		assert.ok(error instanceof NodeApiError);
		assert.match(error.message, pattern);
		assert.equal(requests.length, 1);
		assertNoSecrets(error);
	}
});

test('continue on fail', async () => {
	const setup = {
		params: [{ html: 'a' }, { html: '' }, { html: 'c' }, { html: 'd' }],
		items: [0, 1, 2, 3].map((n) => ({ json: { n } })),
		respond: (request) => (request === 1 ? errorResponse(401, 'Unauthorized', 6) : pdfResponse()),
		continueOnFail: true,
	};
	const regular = await run({ ...setup, onError: 'continueRegularOutput' });
	assert.equal(regular.output.length, 4);
	assert.deepEqual(regular.output[1].json, { n: 1, error: "'HTML' is empty" });
	assert.equal(regular.output[2].json.n, 2);
	assert.match(regular.output[2].json.error, /API key/);
	assert.ok(regular.output[3].binary.data);
	assert.deepEqual(
		regular.output.map(({ pairedItem }) => pairedItem.item),
		[0, 1, 2, 3],
	);

	const separate = await run({ ...setup, onError: 'continueErrorOutput' });
	assert.deepEqual(separate.output[1].json, { error: "'HTML' is empty" });

	const stopped = await run({ ...setup, continueOnFail: false });
	assert.equal(stopped.error.context.itemIndex, 1);
	assert.equal(stopped.requests.length, 1);
});
