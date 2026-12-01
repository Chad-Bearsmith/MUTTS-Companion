export function sizeWealth(input) {
  input.title = input.value
  input.style.setProperty('--wealth-digits', String(input.value.length || 1))
}
