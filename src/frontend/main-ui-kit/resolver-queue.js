export const createSerialInvoker = (invoke) => {
  let queue = Promise.resolve();

  return (resolverName, payload) => {
    const request = queue.then(() => invoke(resolverName, payload));
    queue = request.then(
      () => undefined,
      () => undefined
    );
    return request;
  };
};
