export const updateSelectedPageIds = (currentIds, event) => {
  const target = event && event.target;
  if (!target || target.value === undefined || target.value === null) {
    return currentIds;
  }

  const pageId = String(target.value);
  if (!pageId) return currentIds;

  if (target.checked === true) {
    return currentIds.includes(pageId) ? currentIds : [...currentIds, pageId];
  }

  return currentIds.filter((id) => id !== pageId);
};
