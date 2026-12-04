alter table project_document_versions
  add column image_ids uuid[] not null default '{}';

update project_document_versions
set image_ids = array[image_id]
where format = 'image';

alter table project_document_versions
  drop constraint project_document_version_format_check,
  add constraint project_document_version_format_check check (
    (format = 'markdown' and external_url is null and description = '' and html is null and image_id is null and cardinality(image_ids) = 0)
    or (format = 'link' and external_url is not null and markdown = '' and html is null and image_id is null and cardinality(image_ids) = 0)
    or (format = 'html' and external_url is null and description = '' and markdown = '' and html is not null and image_id is null and cardinality(image_ids) = 0)
    or (format = 'image' and external_url is null and markdown = '' and html is null and image_id is not null
        and cardinality(image_ids) > 0 and image_ids[1] is not distinct from image_id and array_position(image_ids, null) is null)
  );
