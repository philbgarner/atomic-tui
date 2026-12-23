import {
  bar, button, checkbox, colorPicker, column, dialogControl, draw, dropdown, icon, itemGrid, label, list, menu, messageLog, panel,
  radioGroup, row, scrollBox, slider, spacer, stack, tab, tabs, text, textArea, textField, tooltip, windowControl,
} from '../core/index';
import { controlComponent } from './controlComponent';

export const Row = controlComponent(row);
export const Column = controlComponent(column);
export const Stack = controlComponent(stack);
export const Spacer = controlComponent(spacer);
export const Text = controlComponent(text, { textProp: 'text', rich: true });
export const Label = controlComponent(label, { textProp: 'text', rich: true });
export const Draw = controlComponent(draw);
export const Window = controlComponent(windowControl);
export const Panel = controlComponent(panel);
export const Scroll = controlComponent(scrollBox);
export const Log = controlComponent(messageLog);
export const Button = controlComponent(button, { textProp: 'label', rich: true });
export const List = controlComponent(list);
export const Menu = controlComponent(menu);
export const Tabs = controlComponent(tabs);
export const Tab = controlComponent(tab);
export const Dialog = controlComponent(dialogControl);
export const Bar = controlComponent(bar);
export const Icon = controlComponent(icon);
export const ItemGrid = controlComponent(itemGrid);
export const Tooltip = controlComponent(tooltip);
export const TextField = controlComponent(textField);
export const TextArea = controlComponent(textArea);
export const Checkbox = controlComponent(checkbox, { textProp: 'label', rich: true });
export const RadioGroup = controlComponent(radioGroup);
export const Slider = controlComponent(slider);
export const Dropdown = controlComponent(dropdown);
export const ColorPicker = controlComponent(colorPicker);
