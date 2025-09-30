// app/routes/app.bundles.jsx

import { json } from "@remix-run/node";
import { useLoaderData, useSubmit } from "@remix-run/react";
import { Page, Layout, Card, Select, TextField, Checkbox, Button } from "@shopify/polaris";
import { ResourcePicker } from "@shopify/app-bridge-react";
import { useState, useCallback } from "react";
import { authenticate } from "../shopify.server";

// Fetch existing bundles and publication ID
export const loader = async ({ request }) => {
  const { admin } = await authenticate.admin(request);

  const publicationsResponse = await admin.graphql(
    `#graphql
    query Publications {
      publications(first: 1, query:"name:'Online Store'") {
        nodes {
          id
        }
      }
    }`
  );

  const bundlesResponse = await admin.graphql(
    `#graphql
    query GetBundles {
      metaobjects(type: "bundle", first: 50) {
        nodes {
          id
          handle
          fields {
            key
            value
          }
        }
      }
    }`
  );
  
  const publicationsJson = await publicationsResponse.json();
  const bundlesJson = await bundlesResponse.json();

  return json({
    publicationId: publicationsJson.data.publications.nodes[0]?.id,
    bundles: bundlesJson.data.metaobjects.nodes,
  });
};

// app/routes/app.bundles.jsx (continued)

export const action = async ({ request }) => {
  const { admin } = await authenticate.admin(request);
  const formData = await request.formData();

  const handle = formData.get("handle");
  const bundleData = {
    type: "bundle",
    handle: handle,
    fields: [
      { key: "title", value: formData.get("title") },
      { key: "bundle_size", value: formData.get("bundle_size") },
      { key: "allow_duplicates", value: String(formData.get("allow_duplicates") === "on") },
      { key: "products", value: formData.get("products") }, // This will be a stringified JSON array of GIDs
      { key: "variants", value: formData.get("variants") }, // Same as above
    ],
  };

  const response = await admin.graphql(
    `#graphql
    mutation UpsertBundle($metaobject: MetaobjectUpsertInput!) {
      metaobjectUpsert(metaobject: $metaobject) {
        metaobject {
          id
        }
        userErrors {
          field
          message
        }
      }
    }`,
    { variables: { metaobject: bundleData } }
  );

  const responseJson = await response.json();
  const metaobjectId = responseJson.data.metaobjectUpsert.metaobject?.id;
  const publicationId = formData.get("publicationId");

  // If upsert was successful and we have the IDs, publish it
  if (metaobjectId && publicationId) {
    await admin.graphql(
      `#graphql
      mutation PublishBundle($id: ID!, $publicationId: ID!) {
        publishablePublish(id: $id, input: { publicationId: $publicationId }) {
          publishable { id }
        }
      }`,
      { variables: { id: metaobjectId, publicationId: publicationId } }
    );
  }

  return json({ success: true, errors: responseJson.data.metaobjectUpsert.userErrors });
};

// app/routes/app.bundles.jsx (continued)

export default function BundlesPage() {
  const { publicationId, bundles } = useLoaderData();
  const submit = useSubmit();
  
  // State for the form fields
  const [selectedBundleId, setSelectedBundleId] = useState('new');
  const [title, setTitle] = useState('');
  const [handle, setHandle] = useState('');
  const [bundleSize, setBundleSize] = useState('3');
  const [allowDuplicates, setAllowDuplicates] = useState(false);
  const [products, setProducts] = useState([]); // Will store {id, title}
  const [variants, setVariants] = useState([]); // Will store {id, title}

  // State for the resource pickers
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [variantPickerOpen, setVariantPickerOpen] = useState(false);
  
  // When a bundle is selected from the dropdown, populate the form
  const handleBundleSelect = useCallback((value) => {
    setSelectedBundleId(value);
    if (value === 'new') {
      // Reset form for new bundle
      setTitle(''); setHandle(''); setBundleSize('3'); setAllowDuplicates(false); setProducts([]); setVariants([]);
    } else {
      const bundle = bundles.find(b => b.id === value);
      // Helper function to find field value
      const getField = (key) => bundle.fields.find(f => f.key === key)?.value || '';
      
      setTitle(getField('title'));
      setHandle(bundle.handle);
      setBundleSize(getField('bundle_size'));
      setAllowDuplicates(getField('allow_duplicates') === 'true');
      // Note: For a full implementation, you'd fetch product/variant details to show titles
      setProducts(JSON.parse(getField('products') || '[]')); 
      setVariants(JSON.parse(getField('variants') || '[]'));
    }
  }, [bundles]);
  
  function slugify(text) {
    return text.toString().toLowerCase().trim()
      .replace(/\s+/g, '-') // Replace spaces with -
      .replace(/[^\w\-]+/g, '') // Remove all non-word chars
      .replace(/\-\-+/g, '-'); // Replace multiple - with single -
  }

  const handleTitleChange = (value) => {
    setTitle(value);
    setHandle(slugify(value));
  };
  
  const handleSave = () => {
    const formData = new FormData();
    formData.append("publicationId", publicationId);
    formData.append("title", title);
    formData.append("handle", handle);
    formData.append("bundle_size", bundleSize);
    if(allowDuplicates) formData.append("allow_duplicates", "on");
    formData.append("products", JSON.stringify(products.map(p => p.id)));
    formData.append("variants", JSON.stringify(variants.map(v => v.id)));
    
    submit(formData, { method: "post" });
  };
  
  const bundleOptions = [
    { label: 'Create new bundle', value: 'new' },
    ...bundles.map(b => ({
      label: b.fields.find(f => f.key === 'title')?.value || b.handle,
      value: b.id,
    }))
  ];

  return (
    <Page>
      <Layout>
        <Layout.Section>
          <Card>
            <Select
              label="Select Bundle"
              options={bundleOptions}
              onChange={handleBundleSelect}
              value={selectedBundleId}
            />
          </Card>
        </Layout.Section>
        <Layout.Section>
          <Card>
            <TextField label="Title" value={title} onChange={handleTitleChange} autoComplete="off" />
            <TextField label="Handle" value={handle} onChange={setHandle} autoComplete="off" helpText="A unique ID for your bundle, used in the theme section."/>
            <TextField label="Bundle size" type="number" value={bundleSize} onChange={setBundleSize} autoComplete="off" />
            <Checkbox label="Allow duplicates" checked={allowDuplicates} onChange={setAllowDuplicates} />
            
            <Button onClick={() => setProductPickerOpen(true)}>Pick Products</Button>
            <Button onClick={() => setVariantPickerOpen(true)}>Pick Variants (Optional)</Button>
            
            <ResourcePicker
              resourceType="Product"
              open={productPickerOpen}
              onCancel={() => setProductPickerOpen(false)}
              onSelection={(selectPayload) => {
                setProducts(selectPayload.selection.map(p => ({id: p.id, title: p.title})));
                setProductPickerOpen(false);
              }}
              initialSelectionIds={products}
            />
            <ResourcePicker
              resourceType="Product"
              showVariants={true}
              open={variantPickerOpen}
              onCancel={() => setVariantPickerOpen(false)}
              onSelection={(selectPayload) => {
                setVariants(selectPayload.selection.map(v => ({id: v.id, title: v.title})));
                setVariantPickerOpen(false);
              }}
              initialSelectionIds={variants}
            />

          </Card>
        </Layout.Section>
        <Layout.Section>
          <Button primary onClick={handleSave}>Save Bundle</Button>
        </Layout.Section>
      </Layout>
    </Page>
  );
}