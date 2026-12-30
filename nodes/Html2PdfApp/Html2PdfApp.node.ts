import type {
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { generatePdf } from './api';
import { operationFields, outputFields, pdfOptions } from './descriptions';
import { buildRequestBody, getOutputSettings } from './request';

export class Html2PdfApp implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'HTML2PDF.app',
		name: 'html2PdfApp',
		icon: { light: 'file:html2pdfapp.svg', dark: 'file:html2pdfapp.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle:
			'={{ { html: "Generate from HTML", url: "Generate from URL", template: "Generate from template" }[$parameter["operation"]] }}',
		description: 'Generate PDF documents from HTML, URLs and reusable templates',
		defaults: {
			name: 'HTML2PDF.app',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'html2PdfAppApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Generate PDF From HTML',
						value: 'html',
						description: 'Convert HTML markup to a PDF',
						action: 'Generate PDF from HTML',
					},
					{
						name: 'Generate PDF From Template',
						value: 'template',
						description: 'Fill a template saved in HTML2PDF.app with JSON data',
						action: 'Generate PDF from template',
					},
					{
						name: 'Generate PDF From URL',
						value: 'url',
						description: 'Convert a public web page to a PDF',
						action: 'Generate PDF from URL',
					},
				],
				default: 'html',
			},
			...operationFields,
			...outputFields,
			pdfOptions,
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				// Everything is validated before the request, so bad input never costs a credit.
				const { fileName, binaryPropertyName } = getOutputSettings(this, i);
				const body = buildRequestBody(this, i);
				const pdf = await generatePdf(this, i, body);

				returnData.push({
					json: items[i].json,
					binary: {
						...items[i].binary,
						[binaryPropertyName]: await this.helpers.prepareBinaryData(
							pdf,
							fileName,
							'application/pdf',
						),
					},
					pairedItem: { item: i },
				});
			} catch (error) {
				if (this.continueOnFail()) {
					// For the separate error output, n8n recognises a failed item by its JSON holding
					// nothing but the error, and then merges the input JSON back in itself.
					const usesErrorOutput = this.getNode().onError === 'continueErrorOutput';
					returnData.push({
						json: { ...(usesErrorOutput ? {} : items[i].json), error: error.message },
						binary: items[i].binary,
						pairedItem: { item: i },
					});
					continue;
				}

				// Both constructors return an error that already is of their class unchanged.
				throw error instanceof NodeApiError
					? new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i })
					: new NodeOperationError(this.getNode(), error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
