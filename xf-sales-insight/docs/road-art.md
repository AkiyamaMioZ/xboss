# 西部公路 · 迟来的晴天

内置 imagegen 生成空旷的赤岩峡谷与雨后公路，原始画幅 1672 × 941。首页加载同尺寸的 [WebP 底图](../static/img/scenes/road.webp)。[场景脚本](../static/js/launchpad/scene-road.js) 负责以消失点校准车道，实时投影来往车辆、车灯与湿地反光。远处的阵雨、盘旋的鹰和双翼机均由画布绘制。

点击路面可让一辆车驶向落日。带着灵感飞来的双翼机会自动揭晓问题，点击飞机可提前查看。开启减弱动效后，车流停下，灵感直接出现。

## 生成提示词

```text
Use case: photorealistic-natural
Asset type: original cinematic background plate, widescreen landscape 2048 × 1152, 16:9 full bleed
Create a breathtaking, quiet American West road movie still, an endless two-lane asphalt highway disappearing through the vast vermilion desert and iconic, beautifully weathered monumental sandstone buttes of the Colorado Plateau, last light after a desert thunderstorm. Seen by a camera at a modest elevated roadside height (about 6 m), looking forward along the road. The road starts wide at the lower center edge of the frame and runs straight over distant undulating dips, with accurately converging weather-beaten yellow center lines, pale edge lines and narrow gravel shoulders. The distant road vanishing point and the setting golden sun are vertically aligned AROUND 68% FROM THE LEFT, well RIGHT of center horizon at 54% height. The road is COMPLETELY EMPTY of vehicles; it will be used for adding moving vehicles in a separate pass. The sun sits a little above the horizon. The orange sunlight breaks through the indigo storm and side-lights a few wildly sculptural red-orange sandstone towers towards the right edge. Vast vista, magnificent layers of mountain atmosphere dissolving to dusty peach in the distance. Wispy rose-gold, coral and lilac clouds streak across deep blue-violet sky. Very subtle gold reflections on the damp road, no flooding. Distinct natural wiry roadside desert grasses and sagebrush. Deep shadows, rich filmic color separation, Kodachrome, poetic cinematic realism, crisp fine detail. Evoke freedom, hope, and the peace of a long drive.
Important composition: The entire left third of the frame is subdued shadowy deep navy and dusky plum shaded mesa slopes under blue clouds with very little detail. All intense light, road, and major rock formations remain on the right two thirds. Interesting sun-drenched towering buttes asymmetrically silhouetted either side of the sun against the brighter sky on that side. The sun should be small and golden, no blown out whites.
Absolutely NO text, no typography or graphic elements, no road signs, no logos, no watermarks, no vehicles, no people, no lens flare rings or stylized starbursts, no borders and no UI. Just the immersive photograph.
```
