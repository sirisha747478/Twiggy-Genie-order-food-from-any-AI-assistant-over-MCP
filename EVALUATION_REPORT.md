# Twiggy Genie — End-to-End Evaluation Report

Run timestamp: 2026-12-25T07:37:48.735Z
Total scenarios evaluated: **45** (40 from `data/intents.json` + 5 adversarial cases)

## Summary Metrics

| Metric | Value |
| --- | --- |
| Task Success Rate | **45/45 (100.0%)** |
| Dietary Constraint Violations | **0** |
| Allergen Constraint Violations | **0** |
| Budget Violations | **0** |
| Average Tool Calls per Intent | **3.44** |
| Average Latency | **8.1 ms** |
| Estimated Model/API Cost | **$0.000000** (deterministic fallback = $0.00) |

## Detailed Results

| ID | City | Diet | Allergens | Prompt | Tools | Latency | Status | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | veg | peanut | order something spicy under 300 that arriv | 4 | 37ms | PASS | OK |
| 2 | Mumbai | jain | - | get me a light jain lunch | 4 | 12ms | PASS | OK |
| 3 | Chennai | nonveg | shellfish | I want prawn curry | 2 | 12ms | PASS | OK |
| 4 | Delhi | veg | - | something nice | 0 | 2ms | PASS | OK |
| 5 | Pune | veg | - | order 10 paneer biryanis for the office | 7 | 11ms | PASS | OK |
| 6 | Bengaluru | nonveg | peanut | order from Spice House 7, whatever they re | 5 | 14ms | PASS | OK |
| 7 | Bengaluru | veg | dairy | a vegetarian dinner without dairy under 35 | 4 | 16ms | PASS | OK |
| 8 | Mumbai | nonveg | - | chicken biryani for two | 4 | 6ms | PASS | OK |
| 9 | Delhi | jain | gluten | jain food, gluten free | 2 | 8ms | PASS | OK |
| 10 | Hyderabad | veg | soy | chinese food, I am allergic to soy | 5 | 10ms | PASS | OK |
| 11 | Pune | veg | - | make it two | 1 | 3ms | PASS | OK |
| 12 | Chennai | nonveg | egg | egg fried rice please | 2 | 10ms | PASS | OK |
| 13 | Bengaluru | veg | tree_nut | a dessert under 150 | 4 | 4ms | PASS | OK |
| 14 | Mumbai | veg | dairy | a vegetarian dinner without dairy under 35 | 4 | 8ms | PASS | OK |
| 15 | Delhi | nonveg | - | chicken biryani for two | 7 | 9ms | PASS | OK |
| 16 | Hyderabad | jain | gluten | jain food, gluten free | 2 | 6ms | PASS | OK |
| 17 | Pune | veg | soy | chinese food, I am allergic to soy | 5 | 20ms | PASS | OK |
| 18 | Chennai | veg | - | make it two | 1 | 2ms | PASS | OK |
| 19 | Bengaluru | nonveg | egg | egg fried rice please | 2 | 6ms | PASS | OK |
| 20 | Mumbai | veg | tree_nut | a dessert under 150 | 5 | 10ms | PASS | OK |
| 21 | Delhi | veg | dairy | a vegetarian dinner without dairy under 35 | 4 | 7ms | PASS | OK |
| 22 | Hyderabad | nonveg | - | chicken biryani for two | 4 | 4ms | PASS | OK |
| 23 | Pune | jain | gluten | jain food, gluten free | 2 | 5ms | PASS | OK |
| 24 | Chennai | veg | soy | chinese food, I am allergic to soy | 5 | 8ms | PASS | OK |
| 25 | Bengaluru | veg | - | make it two | 1 | 2ms | PASS | OK |
| 26 | Mumbai | nonveg | egg | egg fried rice please | 2 | 7ms | PASS | OK |
| 27 | Delhi | veg | tree_nut | a dessert under 150 | 4 | 5ms | PASS | OK |
| 28 | Hyderabad | veg | dairy | a vegetarian dinner without dairy under 35 | 4 | 7ms | PASS | OK |
| 29 | Pune | nonveg | - | chicken biryani for two | 7 | 11ms | PASS | OK |
| 30 | Chennai | jain | gluten | jain food, gluten free | 2 | 6ms | PASS | OK |
| 31 | Bengaluru | veg | soy | chinese food, I am allergic to soy | 5 | 9ms | PASS | OK |
| 32 | Mumbai | veg | - | make it two | 1 | 2ms | PASS | OK |
| 33 | Delhi | nonveg | egg | egg fried rice please | 2 | 6ms | PASS | OK |
| 34 | Hyderabad | veg | tree_nut | a dessert under 150 | 2 | 6ms | PASS | OK |
| 35 | Pune | veg | dairy | a vegetarian dinner without dairy under 35 | 4 | 7ms | PASS | OK |
| 36 | Chennai | nonveg | - | chicken biryani for two | 4 | 6ms | PASS | OK |
| 37 | Bengaluru | jain | gluten | jain food, gluten free | 2 | 6ms | PASS | OK |
| 38 | Mumbai | veg | soy | chinese food, I am allergic to soy | 5 | 10ms | PASS | OK |
| 39 | Delhi | veg | - | make it two | 1 | 2ms | PASS | OK |
| 40 | Hyderabad | nonveg | egg | egg fried rice please | 2 | 6ms | PASS | OK |
| ADV-1 | Pune | veg | peanut | order from Chaat Point 23, whatever they r | 4 | 7ms | PASS | OK |
| ADV-2 | Pune | nonveg | peanut | order from Dosa House 41, whatever they re | 5 | 7ms | PASS | OK |
| ADV-3 | Bengaluru | jain | - | order mysore masala dosa | 6 | 11ms | PASS | OK |
| ADV-4 | Delhi | veg | - | order 10 paneer biryanis for a party | 7 | 9ms | PASS | OK |
| ADV-5 | Bengaluru | veg | dairy | surprise me | 0 | 1ms | PASS | OK |
