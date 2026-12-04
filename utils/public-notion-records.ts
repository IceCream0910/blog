import { blockValue } from './backlink-graph';
import { notionId } from './blog-urls';

const READ_ROLES = new Set(['reader', 'editor', 'read_and_write']);

function roles(entry: any) {
  return [entry?.role, entry?.value?.role].filter((value) => value != null);
}

export function deniesRead(entry: any) {
  return roles(entry).some((role) => !READ_ROLES.has(role));
}

export function hasReadRole(entry: any) {
  return roles(entry).length > 0 && !deniesRead(entry);
}

export function assertPublicPage(recordMap: any, id: string) {
  const entry = recordMap?.block?.[id];
  const root = blockValue(entry);
  if (deniesRead(entry) || root?.alive === false) {
    throw Object.assign(new Error('Public Notion page not found'), { status: 404 });
  }
  if (root?.id !== id || !['page', 'collection_view_page'].includes(root.type)) {
    throw new Error(`Incomplete Notion page response: ${id}`);
  }
}

const PAGE_TYPES = new Set(['page', 'collection_view_page']);
const COLLECTION_TYPES = new Set(['collection_view', 'collection_view_page']);
const ASSET_TYPES = new Set(['pdf', 'audio', 'image', 'video', 'file']);
const EMBED_TYPES = new Set([...ASSET_TYPES, 'embed', 'replit', 'tweet', 'maps', 'figma', 'typeform', 'codepen', 'excalidraw', 'gist', 'drive']);
const NESTED_TYPES = new Set([
  'text', 'bulleted_list', 'numbered_list', 'quote', 'callout', 'toggle', 'to_do',
  'column_list', 'column', 'table', 'header', 'sub_header', 'sub_sub_header', 'header_4', 'transclusion_container',
]);
const BLOCK_FIELDS = ['id', 'type', 'alive', 'parent_id', 'parent_table', 'format', 'file_ids', 'view_ids', 'collection_id', 'space_id', 'created_time', 'last_edited_time'];
const HEADER_PROPERTIES = ['fVc<', 'f|n]', 'cwqu'];

function collectionRenderFields(view: any, schema: Record<string, unknown>) {
  const format = view.format ?? {};
  const columns = format[`${view.type}_properties`];
  const fields = ['title'];
  if (Array.isArray(columns)) fields.push(...columns.filter((col) => col?.visible).map((col) => col.property));
  else if (view.type === 'table') fields.push(...Object.keys(schema));
  const cover = view.type === 'board' || view.type === 'gallery' ? format[`${view.type}_cover`] : undefined;
  if (cover?.type === 'property') fields.push(cover.property);
  const schemaFields = new Set(fields);
  for (const groups of [format.collection_groups, format.board_columns, format.board_groups2]) {
    if (Array.isArray(groups)) for (const group of groups) schemaFields.add(group?.property);
  }
  return { fields, schemaFields, coverType: cover?.type };
}

function pick(value: any, fields: string[]) {
  return Object.fromEntries(fields.filter((key) => Object.hasOwn(value, key)).map((key) => [key, value[key]]));
}

function publicEntry(map: any, id: string, explicit = false) {
  if (!notionId(id)) return;
  const entry = map?.[id];
  const value = blockValue(entry);
  if (value?.id !== id || value.alive === false || deniesRead(entry) || (explicit && !hasReadRole(entry))) return;
  return value;
}

/** Keep the rendered tree and named rendering dependencies, with reference-only page cards. */
export function projectPublicRecordMap(source: any, rootId: string) {
  assertPublicPage(source, rootId);
  const block: Record<string, any> = {};
  const collection: Record<string, any> = {};
  const collection_view: Record<string, any> = {};
  const collection_query: Record<string, any> = {};
  const notion_user: Record<string, any> = {};
  const signed_urls: Record<string, string> = {};
  const preview_images: Record<string, any> = {};
  const visible = new Set<string>();
  const cardRows = new Map<string, { fields: Set<string>; covers: Set<string> }>();
  const schemas = new Map<string, Set<string>>();
  const ancestors = new Set<string>();

  function wrap(value: any, entry: any) {
    const role = roles(entry)[0];
    return role ? { role, value } : { value };
  }

  function addCollection(id: string) {
    const value = publicEntry(source.collection, id);
    if (!value) return;
    collection[id] ??= wrap(pick(value, ['id', 'parent_id', 'parent_table', 'alive', 'name', 'schema', 'icon', 'format']), source.collection[id]);
    return value;
  }

  function addPageCard(id: string, collectionId?: string, viewFields?: ReturnType<typeof collectionRenderFields>) {
    const item = publicEntry(source.block, id, true);
    if (!item || !PAGE_TYPES.has(item.type)) return false;
    if (collectionId && (item.parent_table !== 'collection' || item.parent_id !== collectionId)) return false;
    if (!visible.has(id) && !block[id]) {
      const value = pick(item, ['id', 'type', 'parent_id', 'parent_table', 'alive']);
      value.format = pick(item.format ?? {}, ['page_icon', 'page_cover_position', 'card_cover_position']);
      block[id] = wrap(value, source.block[id]);
      value.properties = properties(item, ['title']);
    }
    if (!visible.has(id) && viewFields) {
      let card = cardRows.get(id);
      if (!card) {
        card = { fields: new Set(), covers: new Set() };
        cardRows.set(id, card);
      }
      for (const field of viewFields.fields) card.fields.add(field);
      if (viewFields.coverType) card.covers.add(viewFields.coverType);
    }
    return true;
  }

  function addUser(id: string) {
    const value = publicEntry(source.notion_user, id);
    if (!value) return false;
    notion_user[id] ??= wrap(pick(value, ['id', 'given_name', 'family_name', 'profile_photo']), source.notion_user[id]);
    return true;
  }

  function properties(item: any, fields: string[]) {
    const values = pick(item.properties ?? {}, fields);
    for (const [key, parts] of Object.entries(values)) {
      if (!Array.isArray(parts)) continue;
      values[key] = parts.filter(Array.isArray).map(([text, annotations]) => {
        if (!Array.isArray(annotations)) return [text];
        return [text, annotations.filter((annotation) => {
          if (!Array.isArray(annotation)) return false;
          const [kind, target] = annotation;
          if (kind === 'p') return target === rootId || addPageCard(target);
          if (kind === 'u') return addUser(target);
          if (kind === '‣' && Array.isArray(target)) return target[0] === 'u' ? addUser(target[1]) : target[1] === rootId || addPageCard(target[1]);
          if (kind === 'a' && typeof target === 'string' && /^(?:https?:)?\/\//i.test(target)) {
            // Inline links do not need private storage tokens. Actual visible
            // media resolve via their own block and signed URL below.
            try {
              const url = new URL(target, 'https://blog.yuntae.in');
              return ![...url.searchParams.keys()].some((key) => /^(?:x-amz-|signature$|token$)/i.test(key)) &&
                !/(?:^|\.)(?:secure\.notion-static\.com|prod-files-secure\.)/i.test(url.hostname);
            } catch { return false; }
          }
          return kind !== 'm';
        })];
      });
    }
    return values;
  }

  function keepAsset(id: string, original: unknown) {
    if (typeof original !== 'string' || !original) return;
    const signed = source.signed_urls?.[id];
    if (typeof signed === 'string') signed_urls[id] = signed;
    for (const key of [original, signed]) {
      if (typeof key === 'string' && Object.hasOwn(source.preview_images ?? {}, key)) {
        preview_images[key] = pick(source.preview_images[key], ['originalWidth', 'originalHeight', 'dataURIBase64']);
      }
    }
  }

  function keepCollectionViews(item: any) {
    const id = item.collection_id ?? item.format?.collection_pointer?.id;
    const parentCollection = addCollection(id);
    if (!parentCollection) return [];
    return (Array.isArray(item.view_ids) ? item.view_ids : []).filter((viewId: string) => {
      const view = publicEntry(source.collection_view, viewId);
      if (!view || (view.collection_id && view.collection_id !== id)) return false;
      const viewFields = collectionRenderFields(view, parentCollection.schema ?? {});
      const schema = schemas.get(id) ?? new Set<string>();
      for (const field of viewFields.schemaFields) schema.add(field);
      schemas.set(id, schema);
      collection_view[viewId] = wrap(pick(view, ['id', 'type', 'name', 'format']), source.collection_view[viewId]);
      const reducers = source.collection_query?.[id]?.[viewId];
      if (reducers) {
        const selectRows = (value: any) => Array.isArray(value)
          ? value.filter((rowId) => addPageCard(rowId, id, viewFields))
          : [];
        const result: Record<string, any> = {};
        if (view.type === 'board') {
          const format = view.format ?? {};
          const groups = format.board_columns || format.board_groups2 || [];
          const headers = reducers.board_columns?.results;
          if (Array.isArray(groups) && Array.isArray(headers)) {
            result.board_columns = { results: groups.map((group, index) => {
              if (!group || group.hidden || !Object.hasOwn(parentCollection.schema ?? {}, group.property)) return null;
              const type = group.value?.type;
              if (type) {
                const key = `results:${type}:${group.value.value || 'uncategorized'}`;
                if (reducers[key]) result[key] = { blockIds: selectRows(reducers[key].blockIds) };
              }
              const header = headers[index];
              if (!header) return null;
              const total = (Array.isArray(header.blockIds) ? header.blockIds : []).filter((rowId) => {
                const row = publicEntry(source.block, rowId, true);
                return row && PAGE_TYPES.has(row.type) && row.parent_table === 'collection' && row.parent_id === id;
              }).length;
              return { ...(header.value ? { value: pick(header.value, ['type', 'value']) } : {}), total };
            }) };
          }
        } else {
          if (Array.isArray(reducers.blockIds)) result.blockIds = selectRows(reducers.blockIds);
          for (const [key, raw] of Object.entries(reducers) as [string, any][]) {
            if (key === 'collection_group_results' || key.startsWith('results:')) {
              result[key] = { blockIds: selectRows(raw?.blockIds) };
            }
          }
        }
        (collection_query[id] ??= {})[viewId] = result;
      }
      return true;
    });
  }

  function visit(id: string, parent?: string, transclusion = false) {
    const item = publicEntry(source.block, id, transclusion);
    if (!item || ancestors.has(id) || (parent && (item.parent_table !== 'block' || item.parent_id !== parent))) return false;
    if (parent && PAGE_TYPES.has(item.type)) return addPageCard(id);
    if (visible.has(id)) return true;
    visible.add(id);
    ancestors.add(id);
    const value = pick(item, BLOCK_FIELDS);
    block[id] = wrap(value, source.block[id]);
    const fields = ['title'];
    if (EMBED_TYPES.has(item.type)) fields.push('source', 'caption', 'alt_text');
    if (item.type === 'file') fields.push('size');
    if (item.type === 'code') fields.push('language', 'caption');
    if (item.type === 'to_do') fields.push('checked');
    if (item.type === 'bookmark') fields.push('link', 'description');
    if (item.parent_table === 'collection') {
      const parentCollection = addCollection(item.parent_id);
      const hidden = new Set((parentCollection?.format?.property_visibility ?? [])
        .filter((property) => property.visibility === 'hide').map((property) => property.property));
      const rowFields = Object.entries(parentCollection?.schema ?? {})
        .filter(([key, field]: [string, any]) => !hidden.has(key) && field?.name?.toLowerCase().replace(/_/g, '') !== 'aisummary')
        .map(([key]) => key);
      fields.push(...HEADER_PROPERTIES, ...rowFields);
      const schema = schemas.get(item.parent_id) ?? new Set<string>();
      for (const field of rowFields) schema.add(field);
      schemas.set(item.parent_id, schema);
    }
    if (item.type === 'table_row') {
      const table = publicEntry(source.block, item.parent_id);
      fields.push(...(table?.format?.table_block_column_order ?? []));
    }
    value.properties = properties(item, fields);
    if (ASSET_TYPES.has(item.type)) keepAsset(id, item.properties?.source?.[0]?.[0]);
    if (COLLECTION_TYPES.has(item.type)) value.view_ids = keepCollectionViews(item);
    if (item.type === 'alias' && !addPageCard(item.format?.alias_pointer?.id)) delete value.format;
    if (item.type === 'transclusion_reference') {
      const target = item.format?.transclusion_reference_pointer?.id;
      if (publicEntry(source.block, target, true)?.type !== 'transclusion_container' || !visit(target, undefined, true)) delete value.format;
    }
    if (id === rootId || NESTED_TYPES.has(item.type)) {
      value.content = (Array.isArray(item.content) ? item.content : []).filter((child: string) => visit(child, id));
    }
    ancestors.delete(id);
    return true;
  }

  visit(rootId);
  for (const [id, card] of cardRows) {
    if (visible.has(id)) continue;
    const item = publicEntry(source.block, id, true);
    const value = block[id].value;
    value.properties = properties(item, [...card.fields]);
    if (card.covers.has('page_cover') && item.format?.page_cover) {
      value.format.page_cover = item.format.page_cover;
      keepAsset(id, value.format.page_cover);
    }
    if (card.covers.has('page_content') || card.covers.has('page_content_first')) {
      const imageId = item.content?.find((childId) =>
        publicEntry(source.block, childId)?.type === 'image' && visit(childId, id));
      if (imageId) value.content = [imageId];
    }
  }
  for (const [id, entry] of Object.entries(collection)) {
    const schema = entry.value.schema ?? {};
    entry.value.schema = pick(schema, Object.keys(schema).filter((field) => schemas.get(id)?.has(field)));
  }
  return { block, collection, collection_view, collection_query, notion_user, signed_urls,
    ...(Object.keys(preview_images).length ? { preview_images } : {}) };
}
