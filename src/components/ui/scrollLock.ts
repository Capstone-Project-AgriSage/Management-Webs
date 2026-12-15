let locks = 0
let previous = ''

export function lockPageScroll() {
  if (locks++ === 0) {
    previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  return () => {
    if (--locks === 0) document.body.style.overflow = previous
  }
}
