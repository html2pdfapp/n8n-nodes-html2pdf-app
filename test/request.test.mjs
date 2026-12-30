import assert from 'node:assert/strict';
import { test } from 'node:test';

import { node, NodeOperationError, run } from './helpers.mjs';

const template = (params = {}) => ({
	operation: 'template',
	templateId: 'tpl_1',
	templateData: '{}',
	...params,
});

async function assertRejected(params, pattern) {
	const { error, requests } = await run({ params });
	assert.ok(error instanceof NodeOperationError, `expected a rejection for ${pattern}`);
	assert.match(error.message, pattern);
	assert.equal(error.context.itemIndex, 0);
	assert.equal(requests.length, 0, 'no request may be sent for invalid input');
	return error;
}

test('HTML request', async () => {
	const { requests } = await run({ params: { html: '<p>\n"é"</p>' } });
	assert.equal(requests.length, 1);
	const [{ credential, options }] = requests;
	assert.equal(credential, 'html2PdfAppApi');
	assert.equal(options.method, 'POST');
	assert.equal(options.url, 'https://api.html2pdf.app/v1/generate');
	assert.equal(options.encoding, 'arraybuffer');
	assert.ok(options.timeout > 22_000);
	assert.deepEqual(options.body, { html: '<p>\n"é"</p>' });
	await assertRejected({ html: ' ' }, /'HTML' is empty/);
});

test('URL request', async () => {
	const { bodies } = await run({
		params: { operation: 'url', url: ' https://example.com/a?b=1 ' },
	});
	assert.deepEqual(bodies(), [{ url: 'https://example.com/a?b=1' }]);
	await assertRejected({ operation: 'url', url: 'example.com' }, /not a valid web address/);
	await assertRejected({ operation: 'url', url: '' }, /not a valid web address/);
	await assertRejected({ operation: 'url', url: 'file:///etc/passwd' }, /HTTP or HTTPS/);
	await assertRejected({ operation: 'url', url: 'javascript:alert(1)' }, /HTTP or HTTPS/);
});

test('template version selection', async () => {
	for (const [params, expected] of [
		[{ templateVersion: 'live' }, 'tpl_1:live'],
		[{ templateVersion: 'current' }, 'tpl_1:current'],
		[{ templateVersion: 'number', templateVersionNumber: 3 }, 'tpl_1:3'],
	]) {
		const { bodies } = await run({ params: template(params) });
		assert.deepEqual(bodies(), [{ templateId: expected, data: {} }]);
	}
	for (const templateVersionNumber of [0, 1.5, 'x']) {
		await assertRejected(
			template({ templateVersion: 'number', templateVersionNumber }),
			/'Version Number'/,
		);
	}
	await assertRejected(template({ templateId: 'tpl_1:2' }), /must not include a version/);
	await assertRejected(template({ templateId: ' ' }), /'Template ID' is empty/);
});

test('template data as JSON text and as an object from an expression', async () => {
	const data = { client: { name: 'O\'Neil "Bo"' }, items: [{ price: 2 }, { price: 3.5 }] };
	for (const templateData of [JSON.stringify(data), data]) {
		const { bodies } = await run({ params: template({ templateData }) });
		assert.deepEqual(bodies()[0].data, data);
	}
});

test('invalid template data is rejected without quoting it', async () => {
	const error = await assertRejected(
		template({ templateData: '{"iban": SECRET}' }),
		/not valid JSON/,
	);
	assert.doesNotMatch(JSON.stringify([error, error.message, error.stack, error.cause]), /SECRET/);
	for (const templateData of ['[1]', '"text"', 'null', '5', [1], null]) {
		await assertRejected(template({ templateData }), /must be a JSON object/);
	}
	await assertRejected(template({ templateData: '' }), /not valid JSON/);
});

test('only added options are sent', async () => {
	const { bodies } = await run({
		params: template({
			options: { landscape: false, marginTop: 0, css: '', format: 'A5', permissions: ['print'] },
		}),
	});
	assert.deepEqual(bodies(), [
		{
			templateId: 'tpl_1:live',
			data: {},
			landscape: false,
			marginTop: 0,
			format: 'A5',
			permissions: ['print'],
		},
	]);
});

test('option limits', async () => {
	for (const [options, pattern] of [
		[{ waitFor: 11 }, /'Rendering Delay'.*from 0 to 10/],
		[{ waitFor: 1.5 }, /'Rendering Delay'/],
		[{ marginLeft: -1 }, /'Margin Left'/],
		[{ marginLeft: '10' }, /'Margin Left'/],
		[{ scale: 3 }, /'Scale'/],
		[{ css: 'é'.repeat(60_000) }, /'Custom CSS'/],
		[{ width: 100 }, /must be set together/],
		[{ height: 100 }, /must be set together/],
	]) {
		await assertRejected({ options }, pattern);
	}
	for (const options of [
		{ width: 100, height: 200 },
		{ width: 100, singlePage: true },
		{ waitFor: 10, scale: 0.1 },
	]) {
		assert.equal((await run({ params: { options } })).error, undefined);
	}
});

test('the options are exactly the documented synchronous API parameters', () => {
	const { options } = node.description.properties.find(({ name }) => name === 'options');
	assert.deepEqual(options.map(({ name }) => name).sort(), [
		'css',
		'footerTemplate',
		'format',
		'headerTemplate',
		'height',
		'landscape',
		'lazyLoad',
		'marginBottom',
		'marginLeft',
		'marginRight',
		'marginTop',
		'media',
		'ownerPassword',
		'permissions',
		'printBackground',
		'scale',
		'singlePage',
		'userPassword',
		'waitFor',
		'width',
	]);
	for (const name of ['userPassword', 'ownerPassword']) {
		assert.equal(options.find((option) => option.name === name).typeOptions.password, true);
	}
});
