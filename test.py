
class New:
    count = 0
    @classmethod
    def class_create(cls):
        cls.count += 1
        print(cls())
        return cls()

n = New.class_create()
print(New.count, type(n).__name__)