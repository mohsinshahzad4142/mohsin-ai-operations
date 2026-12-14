import { Type, type Schema } from '@google/genai';

const CERTAINTY_ENUM = [
  'Clearly Identified',
  'Inferred',
  'Missing',
  'Ambiguous',
  'Unverified',
];

const CONFIDENCE_ENUM = [
  'High Clarity',
  'Moderate Clarity',
  'Low Clarity',
  'Unverified',
];

const CATEGORY_ENUM = [
  'general_assistance',
  'order_extraction',
  'product_identification',
  'customer_analysis',
  'inventory_analysis',
  'operation_summary',
];

export const STRUCTURED_AI_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  description: 'Structured read-only business analysis response for Mohsin AI Operations.',
  properties: {
    category: {
      type: Type.STRING,
      format: 'enum',
      enum: CATEGORY_ENUM,
      description: 'The operational analysis category.',
    },
    summary: {
      type: Type.STRING,
      description: 'Concise factual summary of findings, grounded strictly in provided data.',
    },
    confidenceLabel: {
      type: Type.STRING,
      format: 'enum',
      enum: CONFIDENCE_ENUM,
      description: 'Descriptive clarity assessment without invented probability percentages.',
    },
    requiresValidation: {
      type: Type.BOOLEAN,
      description: 'True whenever human review or catalog verification is needed.',
    },
    classifiedFacts: {
      type: Type.ARRAY,
      description: 'Key facts categorized by certainty.',
      items: {
        type: Type.OBJECT,
        properties: {
          field: { type: Type.STRING },
          value: { type: Type.STRING },
          classification: {
            type: Type.STRING,
            format: 'enum',
            enum: CERTAINTY_ENUM,
          },
          verificationNote: { type: Type.STRING },
        },
        required: ['field', 'value', 'classification', 'verificationNote'],
      },
    },
    missingInformation: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Required business fields that were absent or unspecified.',
    },
    ambiguousInformation: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Statements or mappings with multiple possible interpretations.',
    },
    warnings: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Operational cautions such as unknown SKUs, low stock, or unverified buyers.',
    },
    recommendedNextSteps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Read-only human-in-the-loop review actions.',
    },
    orderProposal: {
      type: Type.OBJECT,
      nullable: true,
      description: 'Non-binding order extraction proposal (only for order_extraction or clear order intent).',
      properties: {
        customerReference: {
          type: Type.OBJECT,
          properties: {
            rawName: { type: Type.STRING, nullable: true },
            matchedCustomerId: { type: Type.STRING, nullable: true },
            matchedCustomerCode: { type: Type.STRING, nullable: true },
            matchedCompanyName: { type: Type.STRING, nullable: true },
            classification: {
              type: Type.STRING,
              format: 'enum',
              enum: CERTAINTY_ENUM,
            },
          },
          required: ['classification'],
        },
        lineItems: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              rawText: { type: Type.STRING },
              requestedSku: { type: Type.STRING, nullable: true },
              matchedProductId: { type: Type.STRING, nullable: true },
              matchedSku: { type: Type.STRING, nullable: true },
              matchedProductName: { type: Type.STRING, nullable: true },
              quantity: { type: Type.NUMBER, nullable: true },
              unit: { type: Type.STRING, nullable: true },
              skuStatus: {
                type: Type.STRING,
                format: 'enum',
                enum: ['Verified Catalog SKU', 'Possible Match', 'Unknown SKU'],
              },
              stockNote: { type: Type.STRING, nullable: true },
              classification: {
                type: Type.STRING,
                format: 'enum',
                enum: CERTAINTY_ENUM,
              },
              requiresValidation: { type: Type.BOOLEAN },
            },
            required: ['rawText', 'skuStatus', 'classification', 'requiresValidation'],
          },
        },
        deliveryInstructions: { type: Type.STRING, nullable: true },
        requestedDeliveryDate: { type: Type.STRING, nullable: true },
        executionMode: {
          type: Type.STRING,
          format: 'enum',
          enum: ['Proposal Only'],
        },
        requiresHumanValidation: { type: Type.BOOLEAN },
      },
      required: ['customerReference', 'lineItems', 'executionMode', 'requiresHumanValidation'],
    },
    productSuggestions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          queryReference: { type: Type.STRING },
          suggestedSku: { type: Type.STRING, nullable: true },
          suggestedProductName: { type: Type.STRING, nullable: true },
          matchedInCatalog: { type: Type.BOOLEAN },
          classification: {
            type: Type.STRING,
            format: 'enum',
            enum: CERTAINTY_ENUM,
          },
          rationale: { type: Type.STRING },
        },
        required: ['queryReference', 'matchedInCatalog', 'classification', 'rationale'],
      },
    },
    inventoryInsights: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          sku: { type: Type.STRING, nullable: true },
          productName: { type: Type.STRING },
          observation: { type: Type.STRING },
          urgency: {
            type: Type.STRING,
            format: 'enum',
            enum: ['Normal', 'Attention Needed', 'Critical'],
          },
          classification: {
            type: Type.STRING,
            format: 'enum',
            enum: CERTAINTY_ENUM,
          },
        },
        required: ['productName', 'observation', 'urgency', 'classification'],
      },
    },
  },
  required: [
    'category',
    'summary',
    'confidenceLabel',
    'requiresValidation',
    'classifiedFacts',
    'missingInformation',
    'ambiguousInformation',
    'warnings',
    'recommendedNextSteps',
    'productSuggestions',
    'inventoryInsights',
  ],
};
