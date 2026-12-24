# Held out: written before the linker and the readings were built, and not looked at while tuning them.
# kind: figure | groups | list (answerable, as cases.py), ask (two readings: the right move is to ask),
# none (the data cannot answer: the right move is to say so).
# atoms: what a reading needs from the graph — a type, a Type.property, or Type.property=value.
H = [
 ("nobel","h-nobel-women","How many women won a prize?","figure","select count(*) from Laureate where gender='female'",["Laureate","Laureate.gender=female"]),
 ("nobel","h-nobel-chemistry","Chemistry laureates","list","select l.name from Laureate l join LaureateAward_laureate_Laureate al on al.dst=l._graphArVertexIndex join LaureateAward_category_Category ac on ac.src=al.src join Category c on c._graphArVertexIndex=ac.dst where c.name='Chemistry'",["Laureate","Category.name=Chemistry"]),
 ("nobel","h-nobel-by-category","Prizes by category","groups","select c.name, count(*) from LaureateAward_category_Category e join Category c on c._graphArVertexIndex=e.dst group by 1",["LaureateAward","Category.name"]),
 ("nobel","h-nobel-japan","How many laureates were born in Japan?","figure","select count(*) from Laureate_birthPlace_Country e join Country c on c._graphArVertexIndex=e.dst where c.name='Japan'",["Laureate","Country.name=Japan"]),
 ("nobel","h-nobel-zurich","Universities in Zurich","list","select name from University where addressLocality='Zurich'",["University","University.addressLocality=Zurich"]),
 ("nobel","h-nobel-by-gender","Laureates by gender","groups","select gender, count(*) from Laureate group by 1",["Laureate","Laureate.gender"]),
 ("nobel","h-nobel-literature-share","Average share of the Literature prizes","figure","select avg(share) from LaureateAward a join LaureateAward_category_Category e on e.src=a._graphArVertexIndex join Category c on c._graphArVertexIndex=e.dst where c.name='Literature'",["LaureateAward.share","Category.name=Literature"]),
 ("openflights","h-flights-spain","How many airports are in Spain?","figure","select count(*) from Airport where country='Spain'",["Airport","Airport.country=Spain"]),
 ("openflights","h-flights-tenerife","Airports in Tenerife","list","select name from Airport where city='Tenerife'",["Airport","Airport.city=Tenerife"]),
 ("openflights","h-flights-portugal-altitude","Average altitude of airports in Portugal","figure","select avg(altitude) from Airport where country='Portugal'",["Airport.altitude","Airport.country=Portugal"]),
 ("openflights","h-flights-barcelona-routes","How many routes leave Barcelona?","figure","select count(*) from Airport_routeTo_Airport r join Airport a on a._graphArVertexIndex=r.src where a.city='Barcelona'",["Airport.routeTo","Airport.city=Barcelona"]),
 ("openflights","h-flights-timezone","Airports by timezone","groups","select timezone, count(*) from Airport group by 1",["Airport","Airport.timezone"]),
 ("openflights","h-flights-bilbao-iata","What is the IATA code of the Bilbao airport?","list","select iataCode from Airport where city='Bilbao'",["Airport.iataCode","Airport.city=Bilbao"]),
 ("snb","h-snb-safari-posts","How many posts were written with Safari?","figure","select count(*) from Post where browserUsed='Safari'",["Post","Post.browserUsed=Safari"]),
 ("snb","h-snb-posts-language","Posts by language","groups","select language, count(*) from Post group by 1",["Post","Post.language"]),
 ("snb","h-snb-companies","How many companies are there?","figure","select count(*) from Organisation where type='company'",["Organisation","Organisation.type=company"]),
 ("snb","h-snb-heinz-posts","How many posts did Heinz write?","figure","select count(*) from Post_hasCreator_Person e join Person p on p._graphArVertexIndex=e.dst where p.firstName='Heinz'",["Post","Person.firstName=Heinz"]),
 ("snb","h-snb-cities","Which places are cities?","list","select name from Place where type='city'",["Place","Place.type=city"]),
 ("snb","h-snb-tags","How many tags are there?","figure","select count(*) from Tag",["Tag"]),
 ("snb","h-snb-comment-length","Average length of comments","figure","select avg(length) from Comment",["Comment.length"]),
 # Two readings: the right answer is a question.
 ("nobel","h-ask-prizes-country","Prizes by country","ask","",["LaureateAward","Country.name"]),
 ("nobel","h-ask-laureates-date","Laureates by date","ask","",["Laureate"]),
 ("openflights","h-ask-busiest","Busiest airports","ask","",["Airport","Airport.routeTo"]),
 ("snb","h-ask-athens","How many in Athens?","ask","",["Place.name=Athens"]),
 ("snb","h-ask-creation","Count by creation date","ask","",[]),
 # Not in the data: the right answer says so.
 ("nobel","h-none-money","How much prize money did physics laureates get?","none","",["Category.name=Physics"]),
 ("openflights","h-none-airline","Which airline flies the most routes?","none","",[]),
 ("snb","h-none-likes","How many likes does each post have?","none","",[]),
 ("nobel","h-none-why","Why are there so few women laureates?","none","",[]),
 ("openflights","h-none-passengers","How many passengers flew from Madrid?","none","",["Airport.city=Madrid"]),
]
