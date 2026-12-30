import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class Html2PdfAppApi implements ICredentialType {
	name = 'html2PdfAppApi';

	displayName = 'HTML2PDF.app API';

	icon: Icon = {
		light: 'file:../nodes/Html2PdfApp/html2pdfapp.svg',
		dark: 'file:../nodes/Html2PdfApp/html2pdfapp.dark.svg',
	};

	documentationUrl = 'https://html2pdf.app/documentation/';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description: 'The API key from the API Keys page of your HTML2PDF.app dashboard',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'X-API-Key': '={{$credentials.apiKey}}',
			},
		},
	};

	// The API has no endpoint for checking a key. It does check the key before the parameters, so a
	// request without any input is answered with 401 for a bad key and is turned down for its missing
	// input otherwise, without generating a PDF. Statuses that say nothing about the key still fail.
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.html2pdf.app',
			url: '/v1/generate',
			method: 'POST',
			body: {},
			json: true,
			ignoreHttpStatusErrors: { ignore: true, except: [401, 404, 429, 500, 502, 503, 504] },
		},
		rules: [
			{
				type: 'responseCode',
				properties: {
					value: 401,
					message: 'The API key is missing or not valid',
				},
			},
		],
	};
}
