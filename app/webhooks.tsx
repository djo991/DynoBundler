import { authenticate } from "./shopify.server";
import db from "./db.server";

// The GraphQL mutation to create the metaobject definition
const CREATE_BUNDLE_DEFINITION_MUTATION = `
  mutation CreateMetaobjectDefinition($definition: MetaobjectDefinitionCreateInput!) {
    metaobjectDefinitionCreate(definition: $definition) {
      metaobjectDefinition {
        id
        name
        type
      }
      userErrors {
        field
        message
      }
    }
  }`;

// The definition payload
const BUNDLE_DEFINITION = {
  name: "Bundle",
  type: "bundle",
  capabilities: {
    publishable: {
      enabled: true,
    },
  },
  fieldDefinitions: [
    { name: "Title", key: "title", type: "single_line_text_field", required: true },
    { name: "Bundle size", key: "bundle_size", type: "number_integer", required: true },
    { name: "Allow duplicates", key: "allow_duplicates", type: "boolean", required: true },
    { name: "Products", key: "products", type: "list.product_reference" },
    { name: "Variants", key: "variants", type: "list.variant_reference" },
  ],
};


export const action = async ({ request }) => {
  const { topic, shop, admin } = await authenticate.webhook(request);

  if (!admin) {
    // If the admin client isn't available, we can't do anything.
    // This might happen if the webhook is from a shop that has uninstalled the app.
    throw new Response();
  }

  switch (topic) {
    // This is the new case you are adding
    case "APP_INSTALLED":
      console.log(`🚀 App installed on ${shop}. Creating metaobject definition...`);
      const response = await admin.graphql(
        CREATE_BUNDLE_DEFINITION_MUTATION,
        {
          variables: {
            definition: BUNDLE_DEFINITION,
          },
        },
      );
      
      const responseJson = await response.json();
      const userErrors = responseJson.data.metaobjectDefinitionCreate.userErrors;

      if (userErrors && userErrors.length > 0) {
        // This is important for idempotency. If the definition already exists,
        // Shopify returns an error. We can safely ignore this.
        if (userErrors[0].message.includes("has already been taken")) {
          console.log(`Definition for "bundle" already exists on ${shop}. Skipping.`);
        } else {
          console.error("Error creating metaobject definition:", userErrors);
        }
      } else {
        console.log("✅ Metaobject definition created successfully!");
      }
      break;
    
    default:
      throw new Response("Unhandled webhook topic", { status: 404 });
  }

  throw new Response();
};