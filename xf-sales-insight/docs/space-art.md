# 星际驾驶舱

在启动台的场景选择器中选择“星际驾驶舱”，也可在启动地址后加 `?scene=space`。轻点舷窗内的星空，巡航艇会派出一枚探测器。点子从中继卫星发出，点卫星可以提前揭晓。进入沉浸模式后，探测器仍然可用。

## 素材和动画

- 使用内置 imagegen 生成原画，转码为 WebP 后保存到 [space.webp](../static/img/scenes/space.webp)，画幅 1672 × 941。星球、日冕、舷窗和仪表底座都在原画中。没有使用外部图库或在线贴图。
- [scene-space.js](../static/js/launchpad/scene-space.js) 使用 Canvas 2D 绘制运行时的动态层。巡航艇和碎冰为三维网格，经过透视投影、面剔除和方向光着色。座舱雷达和巡航艇使用同一个轨道相位，模拟扫描余辉。日冕、冰晶、翼灯、驾驶台灯带与探测反馈独立绘制。
- 舷窗几何、仪表中心和恒星坐标对应原画像素。项目舞台按视口提供 `S.frame`，场景将该坐标系映射到画面。替换底图时，请同步校准这些锚点。
- 系统启用减少动态效果后，画面保持静止，点击星空会短暂显示静态定位标记。点子将直接进入列表。

## 最终生成提示词

```text
Use case: stylized-concept
Asset type: Original wide cinematic background plate for a starship flight deck. One continuous 16:9 widescreen image, full bleed.
Primary request: From the pilot's seat of a beautifully built dark spacecraft, look through a huge swept panoramic windshield at a spectacular, pearl-blue ringed planet rising above a near moon. A serene, awe-inspiring moment of discovery. Premium photoreal space cinematography, tactile hard-surface industrial design, crisp intricate detail and painterly gradation, not game graphics or a poster.
Composition: Off-center. Planet globe centered at 70 percent of image width, 38 percent of image height. Its diameter is about 50 percent of the image HEIGHT. Gorgeously layered fine luminous ivory ice rings reach out across the sky from the lower left to upper right at a gentle tilt. A thin sunburst of honey sunlight breaks over the planet's far upper-right limb, backlighting translucent cloud bands of white, midnight blue and turquoise. A few small irregular chunks of ice catch the golden light next to the rings. In the distance, dense minute constellations and a delicate Milky Way star cloud drifting into blue haze. In the lower right portion through the canopy, the majestic curved blue rim of a nearby rocky moon with a slender line of copper sunrise and thin striated light above its graphite craters. Very clear silhouette, immense atmospheric depth.
Foreground: cockpit housing frames the image only around its perimeter. A slim charcoal arched canopy rib runs down the far right with a few neat inset lights. A real sculpted mechanical console fills only the lower 17 percent of the image, asymmetric toward the center right, with precise amber pin lights and dim cyan backlit dials recessed into dark gunmetal. The rest is an unobstructed sky. Keep the LEFT TWO FIFTHS quiet, dark blue-black shadow, a few faint stars and practically no detail or bright lights. Dramatic contrast but the highlights stay nuanced and controlled.
Constraints: pure environment with NO people, no chairs, no visible pilot, no hands, no lettering, no words, no numbers, no logos, no overlay graphics or HUD, no floating controls or interface, no title, no watermark, no borders. No lens dirt, no glaring neon, no giant flare, no broad central canopy columns. No other spacecraft.
```
