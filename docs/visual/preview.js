// 离线审阅用，页面业务内容为静态示例。
const canvas = document.querySelector('#canvas')
const size = document.querySelector('#size')
const theme = document.querySelector('#theme')
const chips = document.querySelector('#chips')
const palette = document.querySelector('#palette')
const pages = document.querySelectorAll('.page')
const screens = document.querySelectorAll('[data-screen]')
const roles = {
  rail: '导航底色', strong: '按下', hover: '悬停', primary: '主操作',
  border: '浅边界', tab: '导航选中', soft: '行选中', wash: '背景薄色'
}

function paintTheme () {
  document.documentElement.dataset.theme = theme.value
  for (const button of chips.children) {
    button.setAttribute('aria-pressed', button.dataset.theme === theme.value)
  }
  document.querySelector('#theme-name').textContent = theme.selectedOptions[0].textContent
  const style = getComputedStyle(document.documentElement)
  const samples = Object.entries(roles).map(([token, title]) => {
    const swatch = document.createElement('div')
    const hex = style.getPropertyValue('--brand-' + token).trim().toUpperCase()
    swatch.innerHTML = `<i style="background:${hex}"></i>${title}<code>${hex}</code>`
    return swatch
  })
  document.querySelector('#roles').replaceChildren(...samples)
}

for (const option of theme.options) {
  const button = document.createElement('button')
  button.dataset.theme = option.value
  chips.append(button)
  const hex = getComputedStyle(button).getPropertyValue('--brand-primary').trim().toUpperCase()
  button.innerHTML = `<span class="band"></span><span class="line"><strong>${option.textContent}</strong><code>${hex}</code></span>`
  button.onclick = () => {
    theme.value = option.value
    paintTheme()
  }
}

function showScreen (id) {
  for (const button of screens) button.setAttribute('aria-pressed', button.dataset.screen === id)
  for (const page of pages) page.hidden = page.id !== id
  palette.hidden = id !== 'palette'
  document.querySelector('#desktop').hidden = !palette.hidden
}

function fit () {
  const width = Number(size.value)
  canvas.style.width = width + 'px'
  canvas.style.height = (width === 1080 ? 680 : width * 0.625) + 'px'
  canvas.style.zoom = Math.min(1, document.documentElement.clientWidth / width)
}

for (const button of screens) button.onclick = () => showScreen(button.dataset.screen)
size.onchange = fit
theme.onchange = paintTheme
window.addEventListener('resize', fit)
paintTheme()
showScreen('home')
fit()
