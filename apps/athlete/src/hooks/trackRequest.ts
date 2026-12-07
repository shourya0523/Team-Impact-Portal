/** Each load gets a number. A canceled load never makes an older load current again. */
export const trackRequest = (latest: { current: number }) => {
  const id = ++latest.current;
  const isCurrent = () => id === latest.current;
  return {
    isCurrent,
    cancel: () => {
      if (isCurrent()) latest.current++;
    },
  };
};
