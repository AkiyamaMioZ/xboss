# 智慧森林 · 鹿鸣溪谷

内置 imagegen 生成原创晨林底图，原始画幅 1672 × 941。页面使用同尺寸的 [WebP 资源](../static/img/scenes/forest.webp)。模型只负责静态画作，动态光线、水面与飞行轨迹由 [场景脚本](../static/js/launchpad/scene-forest.js) 绘制。

## 体验方式

启动本机服务后打开 [智慧森林](http://127.0.0.1:8765/?scene=forest)。轻触白鹿，鹿角上的晨露会依次亮起。点击溪水可激起涟漪，点击林间会惊起粉蝶。静候片刻，还能看到一枚叶片从枝头飘落，触水后顺流而下。

带来推荐的是蓝蝶。鼠标靠近时它会展开翅膀停驻。点击它可以提前收下今日点子，揭晓后再点一次即可展开。打开系统的「减少动态效果」时，推荐直接进入今日点子。

## 生成提示词

```text
Use case: stylized-concept.
Asset type: an original premium, full-bleed cinematic landscape painting, 16:9 wide panoramic background, preferably 2048 by 1152, no interface elements.
A serene living sanctuary at first light. Wide establishing shot, low camera just across a shallow woodland stream. An ancient damp temperate woodland with enormous irregular mossy cedar trunks rising beyond the frame, arching boughs hung with trailing moss and ferns, sprays of small luminous spring leaves, polished river rocks, rich cool air in layers. A sinuous, still, reflective jade stream starts in the distance and leads into a clear foreground pool across the lower right quarter.
The emotional focal point is a single, anatomically elegant wild ivory stag bathed in warm light. Place this animal to the RIGHT, centered exactly near 71% of the frame width. It stands with all four hooves at the edge of the shallow water on a tiny mossy spit, dignified side profile facing LEFT, gently looking up toward the light, slender branching natural antlers entirely in frame, lifelike gaze and fur. Its full height including antlers is about 30% of the image height, hooves near 65% image height. A delicate broken mirror reflection in water just beneath it. High-contrast darker woodland behind the pale stag so it stands out clearly. Subtle wild white anemones on moss along the bank. No other animals.
An opening high in the canopy just right of center sends distinct but delicate diagonal pale apricot sun shafts from upper center right down toward the lower left through fine atmospheric mist, lighting a few scattered pools of chartreuse foliage and the rim of the stag. A bright warm patch of reflected sky on the water below. Keep the entire LEFT 40% composed of deeply shadowed low-contrast teal-green trunks and gently blurred cool forest, with absolutely no bright light patches on the left side. Foreground edges softly framed with out-of-focus green leaves. Beautiful sophisticated color contrast, deep petrol and cool blue-green shadows, brilliant honey amber highlights, muted lichen greens. A magnificent sense of scale, silence, stillness, natural wonder. Painterly natural realism, exquisitely crafted environment concept art, cinematic luminous depth and soft dreamy highlights, credible botanical detail and exquisite texture, fine values. No glitter, no fireflies as they will be animated separately. No ornamental magic, no exaggerated glow, no lettering or text, no logos, no UI, no people, no buildings, no graphic borders.
```
