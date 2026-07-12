
1. install as app

   1. install as app in android and ios
   2. login one time - stay logged in (saved locally))
      1. to change default, user must reinstall app
   3. can save friends list (saved locally)
2. New user expereince with friends

   1. create a csv for accounts. include account_name, friends_list.
   2. i have a new accounts.csv [jinglefork.s3.ap-southeast-1.amazonaws.com/accounts.csv
      ](https://jinglefork.s3.ap-southeast-1.amazonaws.com/accounts.csv)now when click on the profile, the friends list should be there (it is ; delimited) when i click on those friends, i should bring to their map. it should work exaclty the same except:
      1. user cannot add new dished to friends
      2. user cannot edit dished to friends
   3. when clicked on the profile, i want to add a friend's list. when i click on this friend's list, i should be able to go load their map (as though logged in to that account, however, user should not be able to edit the food. when click on icon, only show picture, dish name, and desciption)
   4. user should be able to 'add friends' simply by typing in their account name, and it should be
   5. 
3. ~~encourage cooking new dish~~

   1. ~~add column in csv: cooked-before - boolean true (tick) false (no tick)~~
   2. ~~when a dish is added, cooked-before is default to false (do not show the option to change this)~~
   3. ~~when cooked-before is false, the picture should be in B&W. otherwise, it would be original (in color)~~
   4. ~~user can only change this property by clicking on dish and 'edit' the dish~~
