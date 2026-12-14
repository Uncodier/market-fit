import { test, expect } from '../support/records-fixtures';
import { chooseRelation, createRecordUI, editCategory, reloadRecord, saveRecord } from '../support/records-ui';

test('create a category relation, reopen two links, clear them and switch to one', async ({ page, records }) => {
  const ready = await records.admin.client.rpc('records_many_links_ready_v1');
  expect(ready.error, 'Install the Records relation migrations on disposable QA before running this case').toBeNull();
  expect(ready.data).toBe(true);
  const source = await records.category();
  const first = await records.category();
  const second = await records.category();
  const field = 'Related categories';
  const editor = await editCategory(page, source);
  await editor.getByRole('button', { name: 'Add Field', exact: true }).click();
  await editor.getByLabel('Field Name (Storage Key)', { exact: true }).fill('links');
  await editor.getByLabel('Display Label (Optional)', { exact: true }).fill(field);
  await editor.getByRole('combobox', { name: 'Field type for links', exact: true }).click();
  await page.getByRole('option', { name: 'Relation (Categories & entities)', exact: true }).click();
  await expect(editor.getByLabel('Relation target', { exact: true })).toHaveValue('record_category');
  await editor.getByLabel('How many links per record?', { exact: true }).selectOption('many');
  await editor.getByRole('button', { name: 'Save Template', exact: true }).click();
  await expect(editor).toBeHidden();
  const subject = await createRecordUI(page, records, source);
  const picker = page.getByRole('combobox', { name: field, exact: true });
  for (const target of [first, second]) {
    await picker.fill(target.name);
    await page.getByRole('option', { name: target.name, exact: true }).click();
  }
  await saveRecord(page, records, subject.id, { relations: { links: [first.id, second.id] } });
  await reloadRecord(page, subject.title);
  for (const target of [first, second]) {
    await page.getByRole('button', { name: `Remove ${target.name} from ${field}`, exact: true }).click();
  }
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Record saved', { exact: true })).toBeVisible();
  await reloadRecord(page, subject.title);
  await expect(picker).toBeVisible();
  await expect(page.getByRole('list', { name: `${field} links`, exact: true })).toHaveCount(0);
  const changed = await editCategory(page, source);
  await changed.getByText(field, { exact: true }).click();
  await changed.getByLabel('How many links per record?', { exact: true }).selectOption('one');
  await changed.getByRole('button', { name: 'Save Template', exact: true }).click();
  await expect(changed).toBeHidden();
  await page.goto(`/records/${subject.id}`);
  await chooseRelation(page, field, first.name);
  await saveRecord(page, records, subject.id, { relations: { links: first.id } });
  await reloadRecord(page, subject.title);
  await expect(page.getByRole('textbox', { name: field, exact: true })).toHaveValue(first.name);
});