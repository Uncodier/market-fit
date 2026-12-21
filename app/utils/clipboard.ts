export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  
  // Try modern clipboard API first
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Access to the clipboard API itself can also be restricted.
  }

  // Fallback to execCommand for older browsers or if permissions policy blocks the modern API
  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false;
  const previous = document.activeElement;
  const textArea = document.createElement("textarea");
  try {
    textArea.value = text;
    textArea.readOnly = true;
    
    // Make the textarea invisible
    textArea.style.position = "fixed";
    textArea.style.top = "-999999px";
    textArea.style.left = "-999999px";
    textArea.style.width = "2rem";
    textArea.style.height = "2rem";
    textArea.style.padding = "0";
    textArea.style.border = "none";
    textArea.style.outline = "none";
    textArea.style.boxShadow = "none";
    textArea.style.background = "transparent";
    
    document.body.appendChild(textArea);
    
    textArea.focus();
    textArea.select();
    
    if (document.activeElement !== textArea) return false;
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    textArea.remove();
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
  }
}
