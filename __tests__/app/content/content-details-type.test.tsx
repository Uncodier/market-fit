import React, { useState } from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { updateContent } from "@/app/content/actions"
import { ContentDetailsPanel } from "@/app/content/[id]/components/ContentDetailsPanel"
import { EMPTY_CONTENT_EDIT_FORM } from "@/app/content/[id]/content-item-types"
import { useContentSave } from "@/app/content/[id]/hooks/use-content-save"

jest.mock("@/app/content/actions", () => ({ updateContent: jest.fn() }))
jest.mock("@/app/commerce/resolve-relation", () => ({
  resolveRelationId: jest.fn().mockResolvedValue({ id: null }),
}))

const content = { id: "content-one", type: "blog_post", status: "draft" }
const loadContent = jest.fn().mockResolvedValue(undefined)
const setHasUserMadeChanges = jest.fn()

function Editor() {
  const [editForm, setEditForm] = useState({ ...EMPTY_CONTENT_EDIT_FORM, type: content.type })
  const { saveContent } = useContentSave({
    content, editForm, currentSiteId: "site-one", loadContent, setHasUserMadeChanges,
  })
  return <>
    <ContentDetailsPanel content={content} editForm={editForm} setEditForm={setEditForm}
      campaigns={[]} segments={[]} editorsReady setHasUserMadeChanges={setHasUserMadeChanges} />
    <button onClick={saveContent}>Save</button>
  </>
}

it("edits the content type in Details and saves the selected value", async () => {
  HTMLElement.prototype.scrollIntoView ??= jest.fn()
  jest.mocked(updateContent).mockResolvedValue({ content: { ...content, type: "video" } })
  render(<Editor />)

  const selector = screen.getByRole("combobox", { name: "Content Type" })
  expect(selector).toHaveTextContent("Blog Post")
  fireEvent.keyDown(selector, { key: "ArrowDown" })
  fireEvent.click(await screen.findByRole("option", { name: "Video" }))
  expect(selector).toHaveTextContent("Video")
  expect(updateContent).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(loadContent).toHaveBeenCalled())
  expect(updateContent).toHaveBeenCalledWith(expect.objectContaining({ contentId: content.id, type: "video" }))
})